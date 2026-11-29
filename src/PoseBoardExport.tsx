import { useEffect, useId, useState } from "react";
import type { MemoTable } from "./memoTable";
import { findPoseBoardColumn, makePoseBoardPayload, POSE_BOARD_FIELDS, POSE_BOARD_FIELD_LABELS, POSE_BOARD_PRESETS, type PoseBoardField, type PoseBoardPreset } from "./poseBoardAdapter";
import "./poseBoardExport.css";

const presets: Record<PoseBoardPreset, string> = {
  adult: "成人", slender: "細身", child: "子ども", chibi4: "4頭身", chibi2: "2頭身", quadruped: "四足",
};

export default function PoseBoardExport({ title, table }: { title: string; table: MemoTable }) {
  const id = useId();
  const names = table.columns.filter(name => name.trim() !== "" && table.columns.filter(other => other.trim() === name.trim()).length === 1);
  const [selected, setSelected] = useState<Partial<Record<PoseBoardField, string>>>({});
  const [preset, setPreset] = useState<PoseBoardPreset>("adult");
  const [message, setMessage] = useState("");
  function column(field: PoseBoardField): string {
    const selection = selected[field];
    if (selection === undefined) return findPoseBoardColumn(field, names);
    return names.includes(selection) ? selection : "";
  }
  const mapping = { name: column("name"), x: column("x"), y: column("y"), z: column("z") };
  const result = makePoseBoardPayload(table, mapping, preset);
  const json = result.ok ? JSON.stringify(result.data, null, 2) : "";
  useEffect(() => { setMessage(""); }, [json]);

  async function copy() {
    if (!result.ok) return;
    try {
      await navigator.clipboard.writeText(json);
      setMessage("Pose Board用JSONをコピーしました。");
    } catch {
      setMessage("自動コピーできませんでした。JSON欄からコピーしてください。");
    }
  }
  function download() {
    if (!result.ok) return;
    const url = URL.createObjectURL(new Blob([json], { type: "application/json;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    const filename = title.trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 80).trim() || "pose-board";
    link.download = filename + "-pose-board.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage("Pose Board用JSONをダウンロードしました。");
  }

  return <details className="pose-board-export">
    <summary>Pose Board（絵コンテ）へ書き出し</summary>
    <p>表の1行が1コマです。コマ名と任意の全身回転を選択し、関節は初期姿勢のProject JSONを作成します。コマの順番は表の行順です。</p>
    <div className="pose-board-export-columns">
      <label htmlFor={id + "-preset"}>体格プリセット（全コマ共通）<select id={id + "-preset"} value={preset} onChange={event => setPreset(event.target.value as PoseBoardPreset)}>
        {POSE_BOARD_PRESETS.map(value => <option key={value} value={value}>{presets[value]}</option>)}
      </select></label>
      {POSE_BOARD_FIELDS.map(field => <label key={field} htmlFor={id + "-" + field}>{POSE_BOARD_FIELD_LABELS[field]}列{field === "name" ? "（必須）" : "（任意・度）"}
        <select id={id + "-" + field} value={mapping[field]} onChange={event => {
          setMessage(""); setSelected(previous => ({ ...previous, [field]: event.target.value }));
        }}>
          <option value="">{field === "name" ? "列を選ぶ" : "使わない"}</option>
          {names.map(name => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>)}
    </div>
    <p>回転は-180〜180度の整数を入力します。空欄は0度。体格と列の選択は書き出し時の設定で、メモを開き直したら選び直してください。現行Pose Boardの表示はコマ番号で、コマ名はJSONの中に保持されます。台詞・説明・メモタイトルなどは読み込み先に保持されないため、元メモに残ります。</p>
    {result.ok ? <>
      <p role="status">{result.data.frames.length}コマを出力できます。</p>
      <div className="pose-board-export-actions">
        <button type="button" onClick={() => void copy()}>コピー</button><button type="button" onClick={download}>ダウンロード</button>
      </div>
      <label htmlFor={id + "-json"}>Pose Board用JSON<textarea id={id + "-json"} rows={8} value={json} readOnly /></label>
      <p>JSONファイルをダウンロードし、Pose Boardの「ファイル」→「JSON読込」で開いてください。読み込みは編集中のプロジェクトを置き換えるので、先に保存してください。</p>
    </> : <ul className="pose-board-export-errors" role="status">{result.errors.map((error, index) => <li key={index}>{error}</li>)}</ul>}
    {message && <p role="status">{message}</p>}
  </details>;
}
