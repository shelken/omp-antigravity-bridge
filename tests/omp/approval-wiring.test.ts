// Approval-gate wiring at session start, per host: under OMP every session
// registers the one approval tool and only the session that started the realm
// listener stages the shared hook script; under pi the session stages its own
// script and shadows bash/write/edit. Real factory, fake `agy acp`.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import bridgeExtension from "../../extensions/index.ts";
import { logsDir } from "../../src/config.ts";
import { bridgeMcpConfigDir } from "../../src/mcp-server.ts";
import { OMP_APPROVAL_TOOL_NAME } from "../../src/omp/approval-tool.ts";
import { __setHostForTests } from "../../src/omp/host.ts";
import { loadOmpSettingsLookup } from "../../src/omp/approval-settings.ts";
import { createOneshotProvider } from "../../src/omp/oneshot-driver.ts";
import { __resetRealmForTests, approvalHookScriptPath, bridgeRealm } from "../../src/runtime.ts";
import { SessionStore } from "../../src/sessions.ts";
import { model, ompContext, ompUser } from "./fixtures/omp-context.ts";

const FAKE_ACP_SERVER = fileURLToPath(new URL("../helpers/fake-acp-server.mjs", import.meta.url));

type Handler = (event: unknown, ctx: unknown) => unknown;

/** A session on a hand-built ExtensionAPI: OMP-shaped when `kind` is set, pi-shaped otherwise. */
function session(kind?: "main" | "sub") {
	const handlers = new Map<string, Handler[]>();
	const registered: string[] = [];
	const fake = {
		...(kind ? { pi: { settings: {} } } : {}),
		on: (event: string, handler: Handler) => handlers.set(event, [...(handlers.get(event) ?? []), handler]),
		registerProvider: () => {},
		registerTool: (tool: { name: string }) => registered.push(tool.name),
		registerCommand: () => {},
		registerMessageRenderer: () => {},
		registerEntryRenderer: () => {},
		appendEntry: () => {},
		sendMessage: () => {},
		getCommands: () => [],
		getAllTools: () => [],
		getActiveTools: () => [],
	};
	const ctx = {
		...(kind ? { agent: { kind, id: kind === "main" ? "Main" : "0-Task", name: kind, depth: kind === "main" ? 0 : 1 } } : {}),
		hasUI: false,
		mode: "print",
		cwd: process.cwd(),
		ui: { notify: () => {}, setStatus: () => {} },
		isProjectTrusted: () => true,
		getSystemPrompt: () => [],
		sessionManager: { getSessionId: () => `sid-${kind ?? "pi"}`, getEntries: () => [] },
	};
	return {
		// Hand-built fake of the full ExtensionAPI surface; the factory only uses the members above.
		start: async () => {
			await bridgeExtension(fake as unknown as ExtensionAPI);
			for (const handler of handlers.get("session_start") ?? []) await handler({ type: "session_start", reason: "startup" }, ctx);
		},
		shutdown: async () => {
			for (const handler of handlers.get("session_shutdown") ?? []) await handler({ type: "session_shutdown" }, ctx);
		},
		// Everything but the display wrapper and the delegation tool.
		approvalTools: () => registered.filter((name) => name !== "antigravity" && name !== "AskAntigravity"),
	};
}

let tmp: string;
const ENV_KEYS = ["HOME", "PI_CODING_AGENT_DIR", "AGY_BIN", "AGY_ENGINE", "AGY_APPROVALS", "AGY_APPROVALS_GATE_TOOLS", "ACP_FAKE_SCENARIO"] as const;
const savedEnv = new Map<string, string | undefined>(ENV_KEYS.map((key) => [key, process.env[key]]));

beforeEach(() => {
	tmp = fs.mkdtempSync(path.join(os.tmpdir(), "omp-approval-wiring-"));
	const bin = path.join(tmp, "bin", "agy");
	fs.mkdirSync(path.dirname(bin), { recursive: true });
	fs.writeFileSync(bin, `#!/bin/sh\n[ "$1" = "acp" ] && exec "${process.execPath}" "${FAKE_ACP_SERVER}"\nexit 1\n`, { mode: 0o755 });
	const home = path.join(tmp, "home");
	fs.mkdirSync(home, { recursive: true });
	process.env.HOME = home;
	vi.spyOn(os, "homedir").mockReturnValue(home);
	process.env.PI_CODING_AGENT_DIR = path.join(tmp, "agent");
	process.env.AGY_BIN = bin;
	process.env.AGY_ENGINE = "acp";
	process.env.AGY_APPROVALS = "shadow";
	process.env.ACP_FAKE_SCENARIO = "happy";
	vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(async () => {
	await __resetRealmForTests();
	__setHostForTests(undefined);
	vi.restoreAllMocks();
	for (const [key, value] of savedEnv) {
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	}
	fs.rmSync(tmp, { recursive: true, force: true });
});

describe("approval-gate wiring", () => {
	it("OMP: every session registers the approval tool; the first stages the realm's hook script once", async () => {
		__setHostForTests("omp");
		const parent = session("main");
		await parent.start();
		const script = approvalHookScriptPath();
		const hooks = path.join(bridgeMcpConfigDir(), ".agents", "hooks.json");
		expect(fs.existsSync(hooks)).toBe(true);
		fs.appendFileSync(script, "// staged by the parent\n");

		const child = session("sub");
		await child.start();
		expect(parent.approvalTools()).toEqual([OMP_APPROVAL_TOOL_NAME]);
		expect(child.approvalTools()).toEqual([OMP_APPROVAL_TOOL_NAME]);
		expect(fs.readFileSync(script, "utf8")).toContain("// staged by the parent");

		await child.shutdown();
		expect(fs.existsSync(script)).toBe(true);
		await parent.shutdown();
		expect(fs.existsSync(script)).toBe(false);
		expect(fs.existsSync(hooks)).toBe(false);
	}, 30_000);

	it("pi: the session stages its own hook script and shadows bash, write and edit", async () => {
		__setHostForTests("pi");
		const pi = session();
		await pi.start();
		const script = path.join(logsDir(), `approval-hook-${process.pid}.js`);
		expect(fs.existsSync(script)).toBe(true);
		expect(fs.existsSync(path.join(bridgeMcpConfigDir(), ".agents", "hooks.json"))).toBe(true);
		expect(pi.approvalTools().sort()).toEqual(["bash", "edit", "write"]);

		await pi.shutdown();
		expect(fs.existsSync(script)).toBe(false);
	}, 30_000);

	it("OMP: a non-first realm session stages hooks when the first session started with gateMode off", async () => {
		__setHostForTests("omp");
		process.env.AGY_APPROVALS = "off";
		const first = session("main");
		await first.start();
		const script = approvalHookScriptPath();
		const hooks = path.join(bridgeMcpConfigDir(), ".agents", "hooks.json");
		expect(fs.existsSync(hooks)).toBe(false);

		process.env.AGY_APPROVALS = "shadow";
		const second = session("sub");
		await second.start();
		try {
			expect(fs.existsSync(script)).toBe(true);
			expect(fs.existsSync(hooks)).toBe(true);
			expect(second.approvalTools()).toEqual([OMP_APPROVAL_TOOL_NAME]);
		} finally {
			await second.shutdown();
			await first.shutdown();
		}
	}, 30_000);

	it("OMP: approvals.gateTools all stages the catch-all PreToolUse matcher", async () => {
		__setHostForTests("omp");
		process.env.AGY_APPROVALS = "shadow";
		process.env.AGY_APPROVALS_GATE_TOOLS = "all";
		const main = session("main");
		await main.start();
		try {
			const hooksPath = path.join(bridgeMcpConfigDir(), ".agents", "hooks.json");
			const hooks = JSON.parse(fs.readFileSync(hooksPath, "utf8")) as Record<
				string,
				{ PreToolUse?: Array<{ matcher?: string }> }
			>;
			const matchers = Object.values(hooks).flatMap((group) => (group.PreToolUse ?? []).map((entry) => entry.matcher));
			expect(matchers).toContain(".*");
			expect(bridgeRealm().approvalGateTools()).toBe("all");

			// A later in-process session seeing a mid-session config flip must not
			// overwrite the realm's latched gateTools while hooks.json stays staged.
			process.env.AGY_APPROVALS_GATE_TOOLS = "changes";
			const child = session("sub");
			await child.start();
			try {
				expect(bridgeRealm().approvalGateTools()).toBe("all");
			} finally {
				await child.shutdown();
			}

			// A later in-process session resolving its gate to "off" must not delete
			// the live realm's staged hooks.json or reset realm.approvalGateTools(),
			// AND must inherit the active realm gate (registering the approval tool)
			// so its ACP connection's hook tickets do not stall unwired.
			process.env.AGY_APPROVALS = "off";
			const childOff = session("sub");
			await childOff.start();
			try {
				expect(fs.existsSync(hooksPath)).toBe(true);
				expect(bridgeRealm().approvalGateTools()).toBe("all");
				expect(childOff.approvalTools()).toEqual([OMP_APPROVAL_TOOL_NAME]);
			} finally {
				await childOff.shutdown();
			}
		} finally {
			await main.shutdown();
		}
	}, 30_000);

	it("OMP: AskAntigravity refuses fail-closed under auto + gateTools all + read deny when hooks are unstaged", async () => {
		__setHostForTests("omp");
		const values: Record<string, unknown> = {
			"tools.approvalMode": "yolo",
			"tools.approval": { read: "deny" },
			"tools.restrictedFolders": [],
		};
		await loadOmpSettingsLookup(async () => ({
			lookup: (id: string) => (id in values ? { get: () => values[id] } : undefined),
		}));
		process.env.AGY_APPROVALS = "auto";
		process.env.AGY_APPROVALS_GATE_TOOLS = "all";
		const { registerAskAntigravityTool } = await import("../../src/ask-tool.ts");
		let execute:
			| ((
					id: string,
					params: Record<string, unknown>,
					signal?: AbortSignal,
					onUpdate?: unknown,
					ctx?: { model?: { provider?: string } },
			  ) => Promise<{ content: Array<{ text: string }> }>)
			| undefined;
		const pi = {
			pi: { settings: {} },
			registerTool: (tool: { name: string; execute: typeof execute }) => {
				if (tool.name === "AskAntigravity") execute = tool.execute;
			},
			registerCommand: () => {},
			on: () => {},
		};
		await registerAskAntigravityTool(
			pi as unknown as ExtensionAPI,
			[],
			() => {},
			() => "MCP listener failed: EACCES",
			() => "changes", // default realm coverage before staging succeeds
		);
		expect(execute).toBeDefined();
		const res = await execute!("c1", { prompt: "hello" }, undefined, undefined, { model: { provider: "anthropic" } });
		expect(res.content[0]?.text).toContain("approval gate is required");
		expect(res.content[0]?.text).toContain("MCP listener failed: EACCES");
	});

	it("OMP: createOneshotProvider refuses turns fail-closed when gateUnavailable is set", async () => {
		__setHostForTests("omp");
		const oneshot = createOneshotProvider({
			entries: [{ full: "gemini-3.6-flash", id: "gemini-flash" }],
			store: new SessionStore(path.join(tmp, "sessions.json")),
			log: () => {},
			gateUnavailable: () => "MCP listener failed: EACCES",
		});
		try {
			const msg = await oneshot
				.streamSimple(model, ompContext({ messages: [ompUser("side turn")] }), { sessionId: "sid:side:1" })
				.result();
			expect(msg.stopReason).toBe("error");
			expect(msg.errorMessage).toContain("approval gate is required but not active");
			expect(msg.errorMessage).toContain("MCP listener failed: EACCES");
		} finally {
			await oneshot.close();
		}
	});
});
