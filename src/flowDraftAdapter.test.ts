import { describe, expect, it } from "vitest";
import { parseMemoTable, serializeMemoTable } from "./memoTable";
import { createFlowDraftTable, FLOW_DRAFT_FIELDS, FLOW_DRAFT_NODE_TYPES, findFlowDraftColumn, makeFlowDraftDocument } from "./flowDraftAdapter";

const mapping = { id: "ノードID", label: "ラベル", next: "接続先ID", type: "種類", sublabel: "補足" };
const table = (rows: string[][]) => ({ columns: [...createFlowDraftTable().columns, "元メモ"], rows: rows.map(row => [...row, ...Array(6).fill("")].slice(0, 6)) });

describe("native FlowDraft document", () => {
  it("provides fresh blank template and matches literal or alias column names", () => {
    const a = createFlowDraftTable(), b = createFlowDraftTable();
    a.rows[0][0] = "A";
    expect(b.rows).toEqual([["", "", "", "", ""]]);
    expect(FLOW_DRAFT_FIELDS.map(field => findFlowDraftColumn(field, b.columns))).toEqual(b.columns);
    expect(findFlowDraftColumn("id", [" Node ID "])).toBe(" Node ID ");
    expect(findFlowDraftColumn("next", ["node"])) .toBe("");
  });

  it("exports only explicit branching, cycles and isolated nodes while preserving input", () => {
    const input = table([
      ["A", "開始", "B\nC", "start", "\"説明\" | そのまま\n改行", "保持"],
      ["B", "判定", "C", "decision"],
      ["C", "処理", "A", "process"],
      ["D", "孤立", "", ""],
      ["", "", "", "", "", "その他"],
    ]);
    const before = JSON.stringify(input);
    const result = makeFlowDraftDocument("合成・分岐", input, mapping);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const d = result.data;
    expect(d.schemaVersion).toBe(1);
    expect(d.name).toBe("合成・分岐");
    expect(Object.keys(d.nodes)).toEqual(["A", "B", "C", "D"]);
    expect(Object.values(d.conns).map(c => [c.from,c.to])).toEqual([["A","B"],["A","C"],["B","C"],["C","A"]]);
    expect(d.nodes.A).toMatchObject({ type:"start", x:48, y:48, sublabel:"\"説明\" | そのまま\n改行" });
    expect(d.nodes.B).toMatchObject({ type:"decision", w:165, x:328, y:48 });
    expect(d.nodes.D).toMatchObject({ type:"process", x:48, y:248 });
    expect(d.conns.c1).toMatchObject({ fromPort:"right", toPort:"left" });
    expect(d.conns.c4).toMatchObject({ fromPort:"left", toPort:"right" });
    expect(d.semantics.connections.c1).toEqual({ kind:"unspecified", outcome:"unspecified", description:"" });
    expect(d.groups).toEqual({});
    expect(d.nextId).toBe(5);
    expect(JSON.stringify(input)).toBe(before);
    expect(parseMemoTable(serializeMemoTable(input))).toEqual(input);
    expect(makeFlowDraftDocument("合成・分岐", input, mapping)).toEqual(result);
  });

  it("supports arbitrary mapping and doesn't infer edges even for ordered rows", () => {
    const input = { columns: ["内容", "番号"], rows: [["前", "X"],["後", "Y"]] };
    const result = makeFlowDraftDocument("   ", input, { id:"番号", label:"内容" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.name).toBe("無題のフロー");
      expect(result.data.conns).toEqual({});
      expect(result.data.nextId).toBe(1);
      expect(result.data.nodes.X.label).toBe("前");
    }
  });

  it("avoids integer-suffix ID collisions and sets the allocator above each existing ID", () => {
    const result = makeFlowDraftDocument("衝突なし", table([["c1","a","n0300"],["n0300","b","g4"],["g4","c"]]), mapping);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(Object.keys(result.data.conns)).toEqual(["c2","c3"]);
      expect(result.data.nextId).toBe(301);
    }
  });

  it.each(FLOW_DRAFT_NODE_TYPES)("supports native node type %s", type => expect(makeFlowDraftDocument("型",table([["A","ラベル","",type]]),mapping).ok).toBe(true));

  it.each(["", "1", "日本", "A B", "conn-test", "__proto__", "constructor", "prototype", "n9007199254740990", "c9007199254740991", "A".repeat(129)])("rejects invalid or reserved ID %s", id => expect(makeFlowDraftDocument("不正",table([[id,"ラベル"]]),mapping).ok).toBe(false));

  it.each(([
    [["A","一"],[" A ","二"]],
    [["A","一","B"]],
    [["A","一","A"]],
    [["A","一","B\nB"],["B","二"]],
    [["A","一","B\n"],["B","二"]],
    [["A","一","B,C"],["B","二"],["C","三"]],
    [["A","  "]],
    [["A","一","","unknown"]],
    [["","","B"]],
    [["A","a".repeat(4097)]],
    [["A","一","","","a".repeat(4097)]],
    [],
  ] as string[][][]).map(rows => ({ rows })))("rejects malformed graph %# atomically", ({ rows }) => expect(makeFlowDraftDocument("不正",table(rows),mapping).ok).toBe(false));

  it.each([{ id:"", label:"ラベル" }, { ...mapping, next:"不存在" }, { ...mapping, label:"ノードID" }, { ...mapping, type:"接続先ID" }])("rejects missing or repeated mapping %#", invalid => expect(makeFlowDraftDocument("不正",table([["A","ラベル"]]),invalid).ok).toBe(false));

  it.each([{ columns:["id"," id "], rows:[["A","B"]] }, { columns:["id"," "], rows:[["A",""]] }, { columns:["id","name"], rows:[["A"]] }])("rejects malformed source table %#", input => expect(makeFlowDraftDocument("不正",input,{id:"id",label:"name"}).ok).toBe(false));

  it("checks name and UTF-8 byte file limit using pretty JSON", () => {
    expect(makeFlowDraftDocument("a".repeat(4097), table([["A","label"]]), mapping).ok).toBe(false);
    const result = makeFlowDraftDocument("巨大", table(Array.from({length:500}, (_,i)=>[`A${i}`,"字".repeat(4096)])), mapping);
    expect(result).toEqual({ ok:false, errors:["FlowDraftの読み込み上限5MBを超えています。図面を分割してください。"] });
  });

  it("checks native node and edge count bounds", () => {
    expect(makeFlowDraftDocument("巨大",table(Array.from({length:10001},(_,i)=>[`A${i}`,"label"])),mapping).ok).toBe(false);
    const targets = Array.from({length:101},(_,i)=>`B${i}`).join("\n");
    const rows = [...Array.from({length:200},(_,i)=>[`A${i}`,"label",targets]),...Array.from({length:101},(_,i)=>[`B${i}`,"label"])];
    expect(makeFlowDraftDocument("巨大",table(rows),mapping)).toEqual({ok:false,errors:["接続は20000件以内にしてください。"]});
  });
});
