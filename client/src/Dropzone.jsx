import { useRef, useState } from 'react';

export default function Dropzone({ onFile, busy }) {
  const input = useRef(null);
  const [over, setOver] = useState(false);

  const pick = (files) => { if (files && files[0]) onFile(files[0]); };

  return (
    <div
      className={`dropzone ${over ? 'over' : ''} ${busy ? 'busy' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files); }}
      onClick={() => input.current?.click()}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') input.current?.click(); }}
    >
      <input ref={input} type="file" accept=".csv,.xlsx" hidden onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
      <div className="dz-icon">⇪</div>
      <div className="dz-title">{busy ? 'Reading file…' : 'Drag & drop a CSV or Excel file here'}</div>
      <div className="muted small">or click to choose a file · columns: <b>Name</b>, <b>Phone Number</b> · .csv or .xlsx, up to 10 MB</div>
    </div>
  );
}
