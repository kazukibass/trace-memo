import type { MemoTable } from "./memoTable";
import { validateMemoTable } from "./memoTable";

// Native FlowDraft schema v1; diagram-data.js and export.js at 6186c4180356208418d34c341771b85b20d8f3e8.
export const FLOW_DRAFT_NODE_TYPES = ["start", "end", "process", "decision", "io", "db", "api", "loop-start", "loop-end"] as const;
type NodeType = typeof FLOW_DRAFT_NODE_TYPES[number];
type Port = "top" | "right" | "bottom" | "left";
type FlowNode = { id: string; type: NodeType; x: number; y: number; w: number; label: string; sublabel: string; color: string; bgColor: string };
type FlowConnection = { id: string; from: string; fromPort: Port; to: string; toPort: Port; label: string };
type FlowSemantics = { kind: "unspecified"; outcome: "unspecified"; description: string };
export type FlowDraftDocument = {
  schemaVersion: 1; nodes: Record<string, FlowNode>; conns: Record<string, FlowConnection>;
  groups: Record<string, never>; nextId: number; name: string;
  semantics: { connections: Record<string, FlowSemantics> };
};
export type FlowDraftColumnMapping = { id: string; label: string; next?: string; type?: string; sublabel?: string };
export const FLOW_DRAFT_FIELDS = ["id", "label", "next", "type", "sublabel"] as const;
export type FlowDraftField = typeof FLOW_DRAFT_FIELDS[number];
export const FLOW_DRAFT_FIELD_LABELS: Record<FlowDraftField, string> = {
  id: "ノードID", label: "ラベル", next: "接続先ID", type: "種類", sublabel: "補足",
};
const ALIASES: Record<FlowDraftField, readonly string[]> = {
  id: ["ノードid", "id", "node id", "nodeid"],
  label: ["ラベル", "ノード名", "label", "name"],
  next: ["接続先id", "接続先", "next", "to", "target"],
  type: ["種類", "ノード種別", "type"],
  sublabel: ["補足", "説明", "sublabel", "description"],
};
const ID_RE = /^[A-Za-z][A-Za-z0-9_.:-]{0,127}$/;
const RESERVED_IDS = new Set(["__proto__", "constructor", "prototype"]);
const LIMITS = { nodes: 10000, conns: 20000, text: 4096, bytes: 5 * 1024 * 1024 };
type Result = { ok: true; data: FlowDraftDocument } | { ok: false; errors: string[] };

export function createFlowDraftTable(): MemoTable {
  return { columns: ["ノードID", "ラベル", "接続先ID", "種類", "補足"], rows: [["", "", "", "", ""]] };
}
export function findFlowDraftColumn(field: FlowDraftField, names: string[]): string {
  return names.find(name => ALIASES[field].includes(name.trim().toLowerCase())) ?? "";
}
function numericSuffix(id: string): number {
  const match = /^[ncg](\d+)$/.exec(id);
  return match ? Number(match[1]) : 0;
}
function validNodeId(id: string): boolean {
  const n = numericSuffix(id);
  return ID_RE.test(id) && !RESERVED_IDS.has(id) && !id.startsWith("conn-") && Number.isSafeInteger(n) && n < Number.MAX_SAFE_INTEGER - 1;
}
function ports(from: FlowNode, to: FlowNode): [Port, Port] {
  if (from.y === to.y) return from.x < to.x ? ["right", "left"] : ["left", "right"];
  return from.y < to.y ? ["bottom", "top"] : ["top", "bottom"];
}

/** Generate a native, editable draft. No connection is inferred from row order. */
export function makeFlowDraftDocument(title: string, table: MemoTable, mapping: FlowDraftColumnMapping): Result {
  const tableErrors = validateMemoTable(table);
  if (tableErrors.length) return { ok: false, errors: tableErrors };
  const errors: string[] = [];
  const indices: Partial<Record<FlowDraftField, number>> = {};
  const used = new Set<string>();
  for (const field of FLOW_DRAFT_FIELDS) {
    const name = mapping[field];
    if (!name) {
      if (field === "id" || field === "label") errors.push(`${FLOW_DRAFT_FIELD_LABELS[field]}の列を選んでください。`);
      continue;
    }
    const index = table.columns.indexOf(name);
    if (index < 0) errors.push(`${FLOW_DRAFT_FIELD_LABELS[field]}の列が存在しません。`);
    else if (used.has(name)) errors.push(`${FLOW_DRAFT_FIELD_LABELS[field]}には別の列を選んでください。`);
    else { used.add(name); indices[field] = index; }
  }
  const name = title.trim() || "無題のフロー";
  if (name.length > LIMITS.text) errors.push("図面名は4096文字以内にしてください。");
  if (errors.length) return { ok: false, errors };

  const nodes = new Map<string, FlowNode>();
  const pending: { from: string; to: string; row: number }[] = [];
  const seenIds = new Set<string>();
  let highest = 0;
  let rowCount = 0;
  for (const [index, row] of table.rows.entries()) {
    const get = (field: FlowDraftField): string => row[indices[field] ?? -1] ?? "";
    const id = get("id").trim(), label = get("label"), next = get("next"), type = get("type").trim() || "process", sublabel = get("sublabel");
    if (FLOW_DRAFT_FIELDS.every(field => !get(field).trim())) continue;
    rowCount += 1;
    if (rowCount > LIMITS.nodes) return { ok: false, errors: ["ノードは10000件以内にしてください。"] };
    const prefix = `${index + 1}行目：`;
    const rowErrors: string[] = [];
    if (!validNodeId(id)) rowErrors.push("ノードIDは英字で始まる1〜128文字の半角英数字・_.:-（予約IDを除く）で入力してください。");
    else if (seenIds.has(id)) rowErrors.push(`ノードID「${id}」が重複しています。`);
    if (id) seenIds.add(id);
    if (!label.trim()) rowErrors.push("ラベルが空です。");
    if (label.length > LIMITS.text) rowErrors.push("ラベルは4096文字以内にしてください。");
    if (sublabel.length > LIMITS.text) rowErrors.push("補足は4096文字以内にしてください。");
    if (!FLOW_DRAFT_NODE_TYPES.includes(type as NodeType)) rowErrors.push("種類はFlowDraftのノード種別から指定してください。");
    const targets = next.trim() ? next.split(/\r\n|\n|\r/).map(value => value.trim()) : [];
    const seenTargets = new Set<string>();
    for (const to of targets) {
      if (!validNodeId(to)) rowErrors.push("接続先IDが不正です。複数の場合は改行区切り、空行なしで入力してください。");
      else if (to === id) rowErrors.push("同じノード自身には接続できません。");
      else if (seenTargets.has(to)) rowErrors.push(`接続先ID「${to}」が重複しています。`);
      seenTargets.add(to);
    }
    if (rowErrors.length) { errors.push(...rowErrors.map(error => prefix + error)); continue; }
    // Stable row-order draft layout, not a topology inference. A cycle or disconnected nodes are valid.
    const pos = nodes.size;
    nodes.set(id, { id, type: type as NodeType, x: 48 + (pos % 3) * 280, y: 48 + Math.floor(pos / 3) * 200,
      w: type === "decision" ? 165 : 140, label, sublabel, color: "", bgColor: "" });
    highest = Math.max(highest, numericSuffix(id));
    if (pending.length + targets.length > LIMITS.conns) return { ok: false, errors: ["接続は20000件以内にしてください。"] };
    targets.forEach(to => pending.push({ from: id, to, row: index + 1 }));
  }
  if (!nodes.size && !errors.length) errors.push("ノードIDとラベルを1行以上入力してください。");
  for (const edge of pending) if (!nodes.has(edge.to)) errors.push(`${edge.row}行目：接続先ID「${edge.to}」のノードが存在しません。`);
  if (errors.length) return { ok: false, errors };

  const conns: Record<string, FlowConnection> = {};
  const semantics: Record<string, FlowSemantics> = {};
  let seq = 1;
  for (const edge of pending) {
    while (nodes.has(`c${seq}`)) seq += 1;
    const id = `c${seq++}`;
    const from = nodes.get(edge.from)!, to = nodes.get(edge.to)!;
    const [fromPort, toPort] = ports(from, to);
    conns[id] = { id, from: from.id, fromPort, to: to.id, toPort, label: "" };
    semantics[id] = { kind: "unspecified", outcome: "unspecified", description: "" };
    highest = Math.max(highest, numericSuffix(id));
  }
  const data: FlowDraftDocument = { schemaVersion: 1, nodes: Object.fromEntries(nodes), conns, groups: {}, nextId: highest + 1, name, semantics: { connections: semantics } };
  if (new TextEncoder().encode(JSON.stringify(data, null, 2)).byteLength > LIMITS.bytes) return { ok: false, errors: ["FlowDraftの読み込み上限5MBを超えています。図面を分割してください。"] };
  return { ok: true, data };
}
