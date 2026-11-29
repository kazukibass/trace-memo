import type { MemoTable } from "./memoTable";
import { validateMemoTable } from "./memoTable";

// Native Pose Board Project JSON (v0.1), checked against App.tsx/model.ts at
// 7c491ca995aabd59be6dc5bae6c72c001a0a87a5. This is not a shared envelope.
const boneNames = [
  "hip", "spine", "chest", "neck", "head", "leftShoulder", "leftUpperArm",
  "leftLowerArm", "leftHand", "rightShoulder", "rightUpperArm", "rightLowerArm",
  "rightHand", "leftUpperLeg", "leftLowerLeg", "leftFoot", "rightUpperLeg",
  "rightLowerLeg", "rightFoot",
] as const;
type BoneName = typeof boneNames[number];
type Rotation = { x: number; y: number; z: number };
type Pose = Record<BoneName, Rotation>;
const zero = (): Rotation => ({ x: 0, y: 0, z: 0 });
const neutralPose = (): Pose => Object.fromEntries(boneNames.map(name => [name, zero()])) as Pose;
const boneGroups = () => ({
  face: { root: "neck", bones: ["neck", "head"] },
  leftArm: { root: "leftShoulder", bones: ["leftShoulder", "leftUpperArm", "leftLowerArm", "leftHand"] },
  rightArm: { root: "rightShoulder", bones: ["rightShoulder", "rightUpperArm", "rightLowerArm", "rightHand"] },
  body: { root: "hip", bones: ["hip", "spine", "chest"] },
  leftLeg: { root: "leftUpperLeg", bones: ["leftUpperLeg", "leftLowerLeg", "leftFoot"] },
  rightLeg: { root: "rightUpperLeg", bones: ["rightUpperLeg", "rightLowerLeg", "rightFoot"] },
});

export const POSE_BOARD_PRESETS = ["adult", "slender", "child", "chibi4", "chibi2", "quadruped"] as const;
export type PoseBoardPreset = typeof POSE_BOARD_PRESETS[number];
export const POSE_BOARD_FIELDS = ["name", "x", "y", "z"] as const;
export type PoseBoardField = typeof POSE_BOARD_FIELDS[number];
export type PoseBoardMapping = { name: string; x?: string; y?: string; z?: string };
export const POSE_BOARD_FIELD_LABELS: Record<PoseBoardField, string> = {
  name: "コマ名", x: "全身回転 X", y: "全身回転 Y", z: "全身回転 Z",
};
const aliases: Record<PoseBoardField, readonly string[]> = {
  name: ["コマ名", "コマ", "フレーム名", "name", "frame"],
  x: ["全身回転 x", "回転x", "x", "actorrotation.x"],
  y: ["全身回転 y", "回転y", "y", "actorrotation.y"],
  z: ["全身回転 z", "回転z", "z", "actorrotation.z"],
};
export function findPoseBoardColumn(field: PoseBoardField, names: string[]): string {
  return names.find(name => aliases[field].includes(name.trim().toLowerCase())) ?? "";
}
export function createPoseBoardTable(): MemoTable {
  return { columns: ["コマ名", "全身回転 X", "全身回転 Y", "全身回転 Z"], rows: [["", "", "", ""]] };
}

export type PoseBoardFrame = { id: string; name: string; pose: Pose; actorRotation: Rotation };
export type PoseBoardPayload = {
  version: "0.1"; id: "pose-board-poc"; name: "Imported project"; rotationUnit: "radian";
  rig: { type: "primitive-rig"; presetId: PoseBoardPreset; groups: ReturnType<typeof boneGroups>; restPose: Pose };
  backgroundPreset: "city"; studioBackdrop: "none";
  cameras: [{ id: "output-camera"; projection: "perspective"; position: Rotation; target: Rotation; fov: number; ratio: "landscape" }];
  frames: PoseBoardFrame[]; playback: { fps: number; loop: boolean }; assets: [];
};
type Result = { ok: true; data: PoseBoardPayload } | { ok: false; errors: string[] };

/** Exact integer degrees, matching the editor's controls. Blank means neutral. */
function parseDegrees(input: string): number | null {
  const value = input.normalize("NFKC").trim();
  if (value === "") return 0;
  if (!/^[+-]?\d+$/.test(value)) return null;
  const degrees = Number(value);
  if (!Number.isInteger(degrees) || degrees < -180 || degrees > 180) return null;
  return degrees === 0 ? 0 : degrees * Math.PI / 180;
}

export function makePoseBoardPayload(table: MemoTable, mapping: PoseBoardMapping, preset: PoseBoardPreset = "adult"): Result {
  const errors = validateMemoTable(table);
  if (errors.length) return { ok: false, errors };
  const used = new Set<string>();
  const indices: Partial<Record<PoseBoardField, number>> = {};
  for (const field of POSE_BOARD_FIELDS) {
    const column = mapping[field];
    if (!column) {
      if (field === "name") errors.push("コマ名の列を選んでください。");
      continue;
    }
    const index = table.columns.indexOf(column);
    if (index < 0) errors.push(`${POSE_BOARD_FIELD_LABELS[field]}の列が存在しません。`);
    else if (used.has(column)) errors.push(`${POSE_BOARD_FIELD_LABELS[field]}には別の列を選んでください。`);
    else { used.add(column); indices[field] = index; }
  }
  if (!POSE_BOARD_PRESETS.includes(preset)) errors.push("対応する体格プリセットを選んでください。");
  if (errors.length) return { ok: false, errors };

  const frames: PoseBoardFrame[] = [];
  table.rows.forEach((row, index) => {
    const get = (field: PoseBoardField) => row[indices[field] ?? -1] ?? "";
    if (POSE_BOARD_FIELDS.every(field => !get(field).trim())) return;
    const name = get("name");
    if (!name.trim()) errors.push(`${index + 1}行目：コマ名が空です。`);
    const actorRotation = zero();
    for (const axis of ["x", "y", "z"] as const) {
      const rotation = parseDegrees(get(axis));
      if (rotation === null) errors.push(`${index + 1}行目：${POSE_BOARD_FIELD_LABELS[axis]}は-180〜180度の整数を入力してください。`);
      else actorRotation[axis] = rotation;
    }
    frames.push({ id: `trace-frame-${index + 1}`, name, pose: neutralPose(), actorRotation });
  });
  if (!frames.length && !errors.length) errors.push("コマ名のある行を1件以上入力してください。");
  if (errors.length) return { ok: false, errors };
  return { ok: true, data: {
    version: "0.1", id: "pose-board-poc", name: "Imported project", rotationUnit: "radian",
    rig: { type: "primitive-rig", presetId: preset, groups: boneGroups(), restPose: neutralPose() },
    backgroundPreset: "city", studioBackdrop: "none",
    cameras: [{ id: "output-camera", projection: "perspective", position: { x: 0, y: 1.1, z: 9.2 }, target: { x: 0, y: 1.1, z: 0 }, fov: 45, ratio: "landscape" }],
    frames, playback: { fps: 6, loop: true }, assets: [],
  } };
}
