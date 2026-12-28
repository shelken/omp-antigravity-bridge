// Host-independent static text for tool and card renders. Both hosts draw a
// `{ render(width) }` rows object. Rows wrap to the width the way pi's Text
// component did: pi throws on a row wider than the terminal, and OMP cuts it
// without an ellipsis. The ANSI-aware wrap comes from the host's own TUI kit,
// loaded once by loadTextWrap() when the factory starts (setupOmpHost).

import { isOmpHost } from "./host.ts";
import { importLegacyPiTui } from "./legacy-ui.ts";

export interface RowsComponent {
	render(width: number): string[];
	invalidate(): void;
}

type Wrap = (text: string, width: number) => string[];
type Measure = (text: string) => number;

let wrapText: Wrap | undefined;
let measureWidth: Measure | undefined;

function fallbackVisibleWidth(text: string): number {
	// eslint-disable-next-line no-control-regex
	return text.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, "").length;
}

/** Load the host's wrap once per process. Under pi a failure propagates (its
 *  pi-tui is always present). Under OMP 19.1 the root module still exports
 *  `wrapTextWithAnsi`; 19.2 moved it to `/text/width`. */
export async function loadTextWrap(): Promise<void> {
	if (wrapText) return;
	if (!isOmpHost()) {
		const tui = await importLegacyPiTui();
		wrapText = tui.wrapTextWithAnsi as Wrap;
		if (typeof tui.visibleWidth === "function") measureWidth = tui.visibleWidth as Measure;
		return;
	}
	try {
		const legacyRoot = await import("@oh-my-pi/pi-tui");
		if (typeof legacyRoot.wrapTextWithAnsi === "function") {
			wrapText = legacyRoot.wrapTextWithAnsi as Wrap;
			if (typeof legacyRoot.visibleWidth === "function") measureWidth = legacyRoot.visibleWidth as Measure;
			return;
		}
	} catch {
		// Not running under OMP, or no root helper on this version.
	}
	try {
		const widthMod = await import("@oh-my-pi/pi-tui/text/width");
		wrapText = widthMod.wrap;
		if (typeof widthMod.visibleWidth === "function") measureWidth = widthMod.visibleWidth as Measure;
	} catch {
		// Not running under OMP.
	}
}

export interface TextRowsOptions {
	padX?: number;
	padY?: number;
	bg?: (line: string) => string;
}

/** Immutable multi-line text, wrapped per render width (cached per width). */
export function textRows(text: string, options?: TextRowsOptions): RowsComponent {
	const normalized = text.trim() ? text.replace(/\t/g, "   ") : "";
	const padX = Math.max(0, options?.padX ?? 0);
	const padY = Math.max(0, options?.padY ?? 0);
	const bg = options?.bg;
	let cachedWidth = -1;
	let cachedRows: string[] = [];
	return {
		render(width) {
			if (!normalized) return [];
			const totalWidth = Math.max(1, width);
			if (totalWidth !== cachedWidth) {
				cachedWidth = totalWidth;
				const effectivePadX = Math.min(padX, Math.max(0, Math.floor((totalWidth - 1) / 2)));
				const innerWidth = Math.max(1, totalWidth - effectivePadX * 2);
				const wrapped = wrapText ? wrapText(normalized, innerWidth) : normalized.split("\n");
				const leftPad = effectivePadX > 0 ? " ".repeat(effectivePadX) : "";
				const widthOf = measureWidth ?? fallbackVisibleWidth;
				const body = bg
					? wrapped.map((line) => {
							const prefixed = `${leftPad}${line}`;
							const rightFill = Math.max(0, totalWidth - widthOf(prefixed));
							return bg(`${prefixed}${" ".repeat(rightFill)}`);
						})
					: leftPad
						? wrapped.map((line) => `${leftPad}${line}`)
						: wrapped;
				const blankLine = bg ? bg(" ".repeat(totalWidth)) : "";
				const blank = padY > 0 ? Array.from({ length: padY }, () => blankLine) : [];
				cachedRows = blank.length > 0 ? [...blank, ...body, ...blank] : body;
			}
			return cachedRows;
		},
		invalidate() {
			cachedWidth = -1;
		},
	};
}
