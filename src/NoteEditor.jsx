import { useRef, useState } from 'react';
import { Modal } from './Modal';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Bold, Heading2, Italic, List, ListOrdered, Quote, Strikethrough, X } from 'lucide-react';

const extensions = [StarterKit.configure({
  heading: { levels: [2, 3] }, link: false, code: false, codeBlock: false, horizontalRule: false, underline: false, trailingNode: false,
})];

const tools = [
  ['Bold', Bold, 'bold', 'toggleBold'],
  ['Italic', Italic, 'italic', 'toggleItalic'],
  ['Heading', Heading2, 'heading', 'toggleHeading', { level: 2 }],
  ['Bullet list', List, 'bulletList', 'toggleBulletList'],
  ['Numbered list', ListOrdered, 'orderedList', 'toggleOrderedList'],
  ['Quote', Quote, 'blockquote', 'toggleBlockquote'],
  ['Strikethrough', Strikethrough, 'strike', 'toggleStrike'],
];

export default function NoteEditor({ note, onCancel, onSave }) {
  const [title, setTitle] = useState(note.title ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const titleInput = useRef(null);
  const editor = useEditor({
    extensions,
    content: note.content ?? '',
    editorProps: { attributes: { role: 'textbox', 'aria-label': 'Note content', 'aria-multiline': 'true' } },
  });
  const active = useEditorState({
    editor,
    selector: ({ editor }) => tools.map(([, , name, , attrs]) => editor?.isActive(name, attrs) ?? false),
  });

  async function submit(event) {
    event.preventDefault();
    if (!editor || busy) return;
    if (!title.trim()) {
      setError('Enter a note title.');
      return;
    }
    const content = editor.getHTML();
    editor.setEditable(false, false);
    setBusy(true);
    setError('');
    try {
      await onSave({ title: title.trim(), content });
    } catch (failure) {
      editor.setEditable(true, false);
      setError(failure.message);
      setBusy(false);
    }
  }

  function close() {
    if (!busy) onCancel();
  }

  return (
    <Modal onClose={close} title="editor-title" initialFocusRef={titleInput}>
      <form onSubmit={submit}>
        <div className="dialog-header">
          <h2 id="editor-title">{note.id ? 'Edit note' : 'New note'}</h2>
          <button className="icon-button" aria-label="Close editor" type="button" disabled={busy} onClick={close}><X size={21} aria-hidden="true" /></button>
        </div>
        <label>Title<input ref={titleInput} value={title} maxLength={120} required disabled={busy} placeholder="Give your note a title" onChange={(event) => setTitle(event.target.value)} /></label>
        <div className="editor-field">
          <p>Note content</p>
          <div className="editor">
            <div className="toolbar" role="group" aria-label="Formatting">
              {tools.map(([label, Icon, , command, attrs], index) => (
                <button className="icon-button" key={label} type="button" title={label} aria-label={label} aria-pressed={active?.[index] ?? false} disabled={!editor || busy}
                  onClick={() => editor.chain().focus()[command](attrs).run()}><Icon size={17} aria-hidden="true" /></button>
              ))}
            </div>
            <EditorContent editor={editor} />
          </div>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button className="button secondary" type="button" disabled={busy} onClick={close}>Cancel</button>
          <button className="button primary" type="submit" disabled={!editor || busy}>{busy ? 'Saving…' : 'Save note'}</button>
        </div>
      </form>
    </Modal>
  );
}
