// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
import { toCodeMirrorDiagnostic } from "@/lib/cm-vento";
import { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

describe("toCodeMirrorDiagnostic", () => {
  it("shows the message of the server without an addition", () => {
    const view = { state: EditorState.create({ doc: "a\n{{ x |> y }}" }) } as EditorView;
    const diagnostic = toCodeMirrorDiagnostic(view, {
      ruleId: "vento.unsafe-expression",
      severity: "error",
      line: 2,
      column: 1,
      message: "filter not allowed: y",
    });
    expect(diagnostic).toMatchObject({
      from: 2,
      severity: "error",
      message: "filter not allowed: y",
      source: "vento.unsafe-expression",
    });
  });
});
