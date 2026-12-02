export default function SendView({ lists }) {
  return (
    <div>
      <header className="page-head">
        <div>
          <h1>Send message</h1>
          <p className="muted">Write one text and send it to every contact in a saved list through Zoom Phone.</p>
        </div>
      </header>
      <div className="card soon">
        <div className="field">
          <label>List</label>
          <select disabled>
            <option>{lists.length ? `${lists.length} saved list(s) available` : 'No lists yet'}</option>
          </select>
        </div>
        <div className="field">
          <label>Message</label>
          <textarea disabled rows={5} placeholder="Your message…" />
        </div>
        <button className="btn primary" disabled>Send</button>
        <div className="soon-badge">Next milestone: connects to your Zoom Phone SMS API</div>
      </div>
    </div>
  );
}
