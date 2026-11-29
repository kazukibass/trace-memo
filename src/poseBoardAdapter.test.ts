import { describe, expect, it } from "vitest";
import { parseMemoTable, serializeMemoTable } from "./memoTable";
import { createPoseBoardTable, findPoseBoardColumn, makePoseBoardPayload, POSE_BOARD_PRESETS, type PoseBoardMapping, type PoseBoardPreset } from "./poseBoardAdapter";

const columns = [...createPoseBoardTable().columns, "本文"];
const mapping: PoseBoardMapping = { name: columns[0], x: columns[1], y: columns[2], z: columns[3] };

describe("Pose Board native Project export", () => {
  it("creates an independent blank template and resolves aliases", () => {
    const first = createPoseBoardTable();
    const next = createPoseBoardTable();
    first.rows[0][0] = "変更";
    expect(next.rows).toEqual([["", "", "", ""]]);
    expect(findPoseBoardColumn("name", ["説明", " Frame "])).toBe(" Frame ");
    expect(findPoseBoardColumn("x", ["全身回転 X"])).toBe("全身回転 X");
    expect(findPoseBoardColumn("y", ["actorRotation.y"])).toBe("actorRotation.y");
    expect(findPoseBoardColumn("z", ["不明"])).toBe("");
  });

  it("preserves frame names, row order and neutral joints; converts degrees to radians only in derived data", () => {
    const table = { columns, rows: [[" 開始 \n導入", "－９０", "１８０", "", "元メモ専用"], ["", "", "", "", "別用途"], ["中間", "15", "-180", "-0", "セリフ"], ["開始", "", "", "", ""]] };
    const before = JSON.stringify(table);
    const saved = parseMemoTable(serializeMemoTable(table));
    expect(saved).toEqual(table);
    const result = makePoseBoardPayload(saved!, mapping, "quadruped");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.frames.map(frame => frame.name)).toEqual([" 開始 \n導入", "中間", "開始"]);
    expect(result.data.frames.map(frame => frame.id)).toEqual(["trace-frame-1", "trace-frame-3", "trace-frame-4"]);
    expect(result.data.frames[0].actorRotation).toEqual({ x: -Math.PI / 2, y: Math.PI, z: 0 });
    expect(result.data.frames[1].actorRotation).toEqual({ x: Math.PI / 12, y: -Math.PI, z: 0 });
    expect(Object.keys(result.data.rig.restPose)).toHaveLength(19);
    for (const frame of result.data.frames) {
      expect(frame.pose).toEqual(result.data.rig.restPose);
      expect(Object.values(frame.pose).every(rotation => rotation.x === 0 && rotation.y === 0 && rotation.z === 0)).toBe(true);
    }
    expect(result.data.frames[0].pose.hip).not.toBe(result.data.rig.restPose.hip);
    expect(result.data.rig.presetId).toBe("quadruped");
    expect(result.data.rotationUnit).toBe("radian");
    expect(result.data.name).toBe("Imported project");
    expect(result.data.cameras[0].fov).toBe(45);
    expect(result.data.playback).toEqual({ fps: 6, loop: true });
    expect(JSON.stringify(result.data)).not.toContain("元メモ専用");
    expect(JSON.stringify(result.data)).not.toContain("セリフ");
    expect(JSON.stringify(table)).toBe(before);
  });

  it.each(POSE_BOARD_PRESETS)("accepts recognized rig %s", preset => {
    const result = makePoseBoardPayload({ columns: ["自由列"], rows: [["コマA"]] }, { name: "自由列" }, preset);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.rig.presetId).toBe(preset);
      expect(result.data.frames[0].actorRotation).toEqual({ x: 0, y: 0, z: 0 });
    }
  });

  it("blocks missing, unknown or duplicate mapped columns", () => {
    const table = { columns, rows: [["コマ", "0", "0", "0", ""]] };
    for (const invalid of [{ name: "" }, { name: "unknown" }, { name: columns[0], x: columns[0] }, { name: columns[0], y: "unknown" }]) {
      expect(makePoseBoardPayload(table, invalid).ok).toBe(false);
    }
    expect(makePoseBoardPayload(table, mapping, "unknown" as PoseBoardPreset).ok).toBe(false);
  });

  it("blocks invalid table shape and empty/duplicate headers", () => {
    for (const table of [{ columns: ["a", " a "], rows: [["A", "B"]] }, { columns: [""], rows: [["A"]] }, { columns: ["a", "b"], rows: [["A"]] }]) {
      expect(makePoseBoardPayload(table, { name: "a" }).ok).toBe(false);
    }
  });

  it.each(["180.1", "181", "-181", "NaN", "Infinity", "0x12", "30°", "3e1", "1,5", "1.0"])("blocks invalid rotation %s without returning partial frames", value => {
    const result = makePoseBoardPayload({ columns, rows: [["良いコマ", "0", "0", "0", ""], ["不正コマ", value, "", "", ""]] }, mapping);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toContain("2行目");
  });

  it("blocks an unnamed row carrying rotation and a wholly empty project", () => {
    expect(makePoseBoardPayload({ columns, rows: [[" ", "90", "", "", ""]] }, mapping).ok).toBe(false);
    expect(makePoseBoardPayload({ columns, rows: [["", "", "", "", "別用途"]] }, mapping).ok).toBe(false);
    expect(makePoseBoardPayload({ columns, rows: [] }, mapping).ok).toBe(false);
  });
});
