// Everything extensions/index.ts uses from src/omp, behind one import line,
// so upstream changes to that file's import block merge cleanly (each
// separate fork import used to be a conflict point on a sync).
//
// For extensions/index.ts only. Modules under src/ keep importing the
// specific src/omp file they need: several src/omp modules import back from
// src/, and routing src/ through this barrel would turn those into cycles.

export { acpPermissionPolicy, effectiveGateMode, readOmpApprovalSettings } from "./approval-settings.ts";
export { wireOmpApprovalGate } from "./approval-gate.ts";
export {
	POLL_RUN_CARD,
	emitDisplayCard,
	nativeStepMode,
	pollRunSummary,
	registerCardContextFilter,
	registerCardRenderers,
} from "./cards.ts";
export type { NativeSteps } from "./config.ts";
export type { DialogRow } from "./dialog-types.ts";
export {
	createOmpOneshots,
	isOmpWorkerRealm,
	ompModelThinking,
	ompRefusesPatchCleanup,
	ompSessionKind,
	setupOmpHost,
	shouldRegisterReplayWrapper,
	watchOmpModelChanges,
	type OmpModelThinking,
} from "./extension.ts";
export { isOmpHost } from "./host.ts";
export { importLegacyDialogs } from "./legacy-ui.ts";
export { collectOmpNativeFileOps, emitNativeEventStep } from "./native-fileops.ts";
export { applySettingsChange } from "./settings.ts";
export { nativeStepsPickerRows, nativeStepsSettingsRows, runStepsCommand } from "./native-steps.ts";
export { showReport } from "./report.ts";
export { ompSettingsMenu } from "./pickers.ts";
export { sessionKindOf, type SessionKind } from "./runtime.ts";
export { importReplayedSession } from "./session-import.ts";
export { canonicalToolArgPaths } from "./edit-paths.ts";
