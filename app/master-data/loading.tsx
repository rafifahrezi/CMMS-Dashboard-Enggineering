export default function MasterDataLoading() {
  return (
    <main id="main-content" className="asset-page">
      <div className="page-heading">
        <div>
          <h1>Master Data</h1>
          <p>Memuat data referensi...</p>
        </div>
      </div>
      <section className="asset-panel" aria-busy="true" aria-live="polite">
        <div className="asset-toolbar">
          <div>
            <h2>Memuat master data</h2>
            <p>Mengambil data sesuai scope akses Anda.</p>
          </div>
        </div>
        <div className="empty-state">
          <strong>Mohon tunggu</strong>
          <p>Daftar akan tampil setelah data selesai dimuat.</p>
        </div>
      </section>
    </main>
  );
}
