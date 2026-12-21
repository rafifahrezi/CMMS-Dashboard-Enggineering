"use client";

import { useEffect } from "react";

export default function UsersError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main id="main-content" className="asset-page">
      <section className="asset-panel">
        <div className="empty-state" role="alert">
          <strong>Gagal memuat halaman user</strong>
          <p>Terjadi kesalahan saat memuat data. Silakan coba lagi.</p>
          <button type="button" className="primary-button" onClick={reset}>
            Coba lagi
          </button>
        </div>
      </section>
    </main>
  );
}
