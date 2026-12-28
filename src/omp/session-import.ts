// Host-compatible session creation for `/agy sessions` import.
//
// pi's `cmdCtx.newSession` supports `setup(sessionManager)` with
// `appendSessionInfo(title)` plus `withSession(replacedCtx)` to bind the new
// session id. OMP's `newSession` exposes `setup(sessionManager)` with
// `setSessionName(title, "user")` and omits `withSession` (the new session is
// already committed before `setup` runs). Running the bind step after
// `newSession` resolves whenever `withSession` did not run keeps both hosts
// working identically.

import type { Message } from "@earendil-works/pi-ai";

export interface SessionImportUi {
	notify(message: string, type?: "info" | "warning" | "error"): void;
}

interface SetupSessionManager {
	appendMessage?(message: Message): void;
	appendSessionInfo?(name: string): void;
	setSessionName?(name: string, source?: string): Promise<boolean> | boolean;
	getSessionId?(): string;
}

export interface SessionImportCommandContext {
	cwd: string;
	ui?: SessionImportUi;
	sessionManager?: { getSessionId?: () => string };
	newSession: (options?: {
		setup?: (sessionManager: unknown) => Promise<void>;
		withSession?: (replacedCtx: {
			cwd: string;
			ui: SessionImportUi;
			sessionManager: { getSessionId?: () => string };
		}) => Promise<void>;
	}) => Promise<{ cancelled: boolean }>;
}

export async function importReplayedSession(
	cmdCtx: SessionImportCommandContext,
	opts: {
		messages: readonly Message[];
		title?: string;
		bind: (sessionId: string | undefined, cwd: string, ui: SessionImportUi) => void;
	},
): Promise<{ cancelled: boolean }> {
	let bound = false;
	let setupSessionId: string | undefined;
	const created = await cmdCtx.newSession({
		setup: async (rawSm) => {
			const sm = rawSm as SetupSessionManager | undefined;
			if (!sm) return;
			for (const message of opts.messages) sm.appendMessage?.(message);
			if (opts.title) {
				if (typeof sm.appendSessionInfo === "function") {
					sm.appendSessionInfo(opts.title);
				} else if (typeof sm.setSessionName === "function") {
					await sm.setSessionName(opts.title, "user");
				}
			}
			setupSessionId = sm.getSessionId?.();
		},
		withSession: async (replacedCtx) => {
			bound = true;
			opts.bind(replacedCtx.sessionManager?.getSessionId?.(), replacedCtx.cwd, replacedCtx.ui);
		},
	});
	if (!created.cancelled && !bound && cmdCtx.ui) {
		const sid = setupSessionId ?? cmdCtx.sessionManager?.getSessionId?.();
		opts.bind(sid, cmdCtx.cwd, cmdCtx.ui);
	}
	return created;
}
