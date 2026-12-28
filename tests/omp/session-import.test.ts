import { describe, expect, it } from "vitest";
import type { Message } from "@earendil-works/pi-ai";
import { importReplayedSession, type SessionImportUi } from "../../src/omp/session-import.ts";

const sampleMessages: Message[] = [
	{ role: "user", content: [{ type: "text", text: "hello" }], timestamp: 1 },
];

describe("importReplayedSession", () => {
	it("uses appendSessionInfo and withSession under pi", async () => {
		const appended: Message[] = [];
		const titles: string[] = [];
		const bound: Array<{ sid: string | undefined; cwd: string }> = [];
		const replacedUi: SessionImportUi = { notify: () => {} };

		const result = await importReplayedSession(
			{
				cwd: "/old",
				ui: { notify: () => {} },
				newSession: async (options) => {
					await options?.setup?.({
						appendMessage: (m: Message) => appended.push(m),
						appendSessionInfo: (name: string) => titles.push(name),
						getSessionId: () => "sid-setup",
					});
					await options?.withSession?.({
						cwd: "/new",
						ui: replacedUi,
						sessionManager: { getSessionId: () => "sid-pi" },
					});
					return { cancelled: false };
				},
			},
			{
				messages: sampleMessages,
				title: "Imported Pi Session",
				bind: (sid, cwd) => bound.push({ sid, cwd }),
			},
		);

		expect(result).toEqual({ cancelled: false });
		expect(appended).toEqual(sampleMessages);
		expect(titles).toEqual(["Imported Pi Session"]);
		expect(bound).toEqual([{ sid: "sid-pi", cwd: "/new" }]);
	});

	it("uses setSessionName and binds after newSession under OMP (no withSession)", async () => {
		const appended: Message[] = [];
		const named: Array<[string, string | undefined]> = [];
		const bound: Array<{ sid: string | undefined; cwd: string }> = [];
		const ui: SessionImportUi = { notify: () => {} };

		const result = await importReplayedSession(
			{
				cwd: "/work",
				ui,
				sessionManager: { getSessionId: () => "sid-old" },
				newSession: async (options) => {
					await options?.setup?.({
						appendMessage: (m: Message) => appended.push(m),
						setSessionName: async (name: string, source?: string) => {
							named.push([name, source]);
							return true;
						},
						getSessionId: () => "sid-omp-new",
					});
					return { cancelled: false };
				},
			},
			{
				messages: sampleMessages,
				title: "Imported OMP Session",
				bind: (sid, cwd) => bound.push({ sid, cwd }),
			},
		);

		expect(result).toEqual({ cancelled: false });
		expect(appended).toEqual(sampleMessages);
		expect(named).toEqual([["Imported OMP Session", "user"]]);
		expect(bound).toEqual([{ sid: "sid-omp-new", cwd: "/work" }]);
	});

	it("does not bind when newSession is cancelled", async () => {
		const bound: unknown[] = [];
		const result = await importReplayedSession(
			{
				cwd: "/work",
				ui: { notify: () => {} },
				newSession: async () => ({ cancelled: true }),
			},
			{
				messages: sampleMessages,
				title: "Cancelled",
				bind: (sid, cwd) => bound.push({ sid, cwd }),
			},
		);

		expect(result).toEqual({ cancelled: true });
		expect(bound).toEqual([]);
	});
});
