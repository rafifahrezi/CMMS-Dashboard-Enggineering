"use client";

import Link from "next/link";

export default function MasterDataError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main id="main-content" className="asset-page">
      <div className="page-heading">
        <div>
          <h1>Master Data</h1>
          <p>Terjadi kesalahan saat memuat data referensi.</p>
        </div>
      </div>
      <section className="asset-panel">
        <div className="alert alert-error" role="alert">
          Data master tidak dapat dimuat. Coba muat ulang halaman.
        </div>
        <div className="form-actions">
          <button type="button" className="primary-button" onClick={reset}>
            Coba lagi
          </button>
          <Link href="/master-data" className="secondary-button">
            Kembali ke Master Data
          </Link>
        </div>
      </section>
    </main>
  );
}
