"use client";

export default function MaintenanceError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main id="main-content" className="asset-page pm-page">
      <div className="alert alert-error" role="alert">
        <strong>Gagal memuat halaman Maintenance.</strong>
        <p>{error.digest ? `Referensi: ${error.digest}` : "Terjadi kesalahan saat mengambil data."}</p>
        <button type="button" className="secondary-button" onClick={reset}>
          Coba lagi
        </button>
      </div>
    </main>
  );
}
