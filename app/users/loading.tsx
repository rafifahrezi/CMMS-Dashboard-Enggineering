export default function UsersLoading() {
  return (
    <main id="main-content" className="asset-page">
      <section className="asset-panel">
        <div className="empty-state" role="status" aria-live="polite">
          <strong>Memuat data user...</strong>
          <p>Mohon tunggu sebentar.</p>
        </div>
      </section>
    </main>
  );
}
