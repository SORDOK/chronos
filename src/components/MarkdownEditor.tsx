import { useEffect, useRef } from "react";
import { markdown } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap, placeholder } from "@codemirror/view";
import { basicSetup } from "codemirror";

type MarkdownEditorProps = {
  value: string;
  onChange: (value: string) => void;
  onSave: () => void;
};

export function MarkdownEditor({ value, onChange, onSave }: MarkdownEditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  const initialValue = useRef(value);
  const syncingRef = useRef(false);

  useEffect(() => {
    onChangeRef.current = onChange;
    onSaveRef.current = onSave;
  });

  useEffect(() => {
    if (!hostRef.current) {
      return;
    }

    const state = EditorState.create({
      doc: initialValue.current,
      extensions: [
        basicSetup,
        markdown(),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ "aria-label": "Текст заметки" }),
        placeholder("Начните писать…"),
        EditorView.theme(
          {
            "&": {
              height: "100%",
              backgroundColor: "transparent",
              color: "#cbd5e1",
            },
            ".cm-scroller": {
              overflow: "auto",
              fontFamily: "'Segoe UI Variable', 'Segoe UI', system-ui, sans-serif",
            },
            ".cm-content": {
              padding: "16px 0",
              fontSize: "15.5px",
              lineHeight: "1.72",
              caretColor: "#a78bfa",
            },
            ".cm-line": {
              padding: "0 4px",
            },
            ".cm-cursor, .cm-dropCursor": {
              borderLeftColor: "#a78bfa",
            },
            "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
              {
                backgroundColor: "rgba(167, 139, 250, 0.22)",
              },
            ".cm-gutters": {
              display: "none",
            },
            ".cm-activeLine": {
              backgroundColor: "rgba(148, 163, 184, 0.06)",
            },
            ".cm-activeLineGutter": {
              backgroundColor: "transparent",
            },
            ".cm-placeholder": {
              color: "#475569",
            },
          },
          { dark: true },
        ),
        keymap.of([
          {
            key: "Mod-s",
            run: () => {
              onSaveRef.current();
              return true;
            },
          },
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !syncingRef.current) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({
      state,
      parent: hostRef.current,
    });

    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) {
      return;
    }

    const current = view.state.doc.toString();
    if (current === value) {
      return;
    }

    syncingRef.current = true;
    view.dispatch({
      changes: {
        from: 0,
        to: current.length,
        insert: value,
      },
    });
    syncingRef.current = false;
  }, [value]);

  return <div className="markdown-editor" ref={hostRef} />;
}
