import { useEffect, useId, useState } from "react";
import type { MemoTable } from "./memoTable";
import { findFlowDraftColumn, makeFlowDraftDocument, FLOW_DRAFT_FIELDS, FLOW_DRAFT_FIELD_LABELS, FLOW_DRAFT_NODE_TYPES, type FlowDraftField } from "./flowDraftAdapter";
import "./flowDraftExport.css";

export default function FlowDraftExport({ title, table }: { title: string; table: MemoTable }) {
  const id = useId();
  const names = table.columns.filter(name => name.trim() !== "" && table.columns.filter(other => other.trim() === name.trim()).length === 1);
  const [selected, setSelected] = useState<Partial<Record<FlowDraftField, string>>>({});
  const [message, setMessage] = useState("");
  function column(field: FlowDraftField): string {
    const selection = selected[field];
    if (selection === undefined) return findFlowDraftColumn(field, names);
    return names.includes(selection) ? selection : "";
  }
  const mapping = { id: column("id"), label: column("label"), next: column("next"), type: column("type"), sublabel: column("sublabel") };
  const result = makeFlowDraftDocument(title, table, mapping);
  const json = result.ok ? JSON.stringify(result.data, null, 2) : "";
  useEffect(() => { setMessage(""); }, [json]);

  async function copy() {
    if (!result.ok) return;
    try {
      await navigator.clipboard.writeText(json);
      setMessage("FlowDraft用JSONをコピーしました。");
    } catch {
      setMessage("自動コピーできませんでした。JSON欄からコピーしてください。");
    }
  }

  function download() {
    if (!result.ok) return;
    const url = URL.createObjectURL(new Blob([json], { type: "application/json;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    const name = result.data.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 80).trim() || "flow-draft";
    link.download = name + "-flow-draft.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage("FlowDraft用JSONをダウンロードしました。");
  }

  return <details className="flow-draft-export">
    <summary>FlowDraft（フロー図）へ書き出し</summary>
    <p>表の1行を1ノードとして、指定した接続先だけをつなぎます。元のメモを変えず、編集できるFlowDraftの図面JSONを生成します。</p>
    <div className="flow-draft-export-columns">
      {FLOW_DRAFT_FIELDS.map(field => {
        const optional = field !== "id" && field !== "label";
        return <label key={field} htmlFor={id + "-" + field}>{FLOW_DRAFT_FIELD_LABELS[field]}列{optional ? "（任意）" : "（必須）"}
          <select id={id + "-" + field} value={mapping[field]} onChange={event => {
            setMessage("");
            setSelected(previous => ({ ...previous, [field]: event.target.value }));
          }}>
            <option value="">{optional ? "使わない" : "列を選ぶ"}</option>
            {names.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>;
      })}
    </div>
    <p>ノードIDは英字から始めます。例：A、B、step-1。接続先が複数あるときは相手のIDを1行ずつ入力します。未指定なら接続しません。行の順番から接続を推測することはありません。</p>
    <p>種類は空欄ならprocess。指定可能：{FLOW_DRAFT_NODE_TYPES.join("、")}。補足はノードの説明欄になります。配置は行順の下書きで、接続の意味は未指定です。列の選択は書き出し時の設定です。</p>
    <p>FlowDraftでは現在の図面が置き換わるため、先に編集中の図を保存してからJSONファイルを読み込んでください。</p>
    {result.ok ? <>
      <p role="status">{Object.keys(result.data.nodes).length}ノード / {Object.keys(result.data.conns).length}接続を出力できます。</p>
      <div className="flow-draft-export-actions">
        <button type="button" onClick={() => void copy()}>コピー</button>
        <button type="button" onClick={download}>ダウンロード</button>
      </div>
      <label htmlFor={id + "-json"}>FlowDraft用JSON<textarea id={id + "-json"} readOnly rows={8} value={json} /></label>
    </> : <ul className="flow-draft-export-errors" role="status">{result.errors.map((error, index) => <li key={index}>{error}</li>)}</ul>}
    {message && <p role="status">{message}</p>}
  </details>;
}
