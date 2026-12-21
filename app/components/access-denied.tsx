import Link from "next/link";

export default function AccessDenied({
  title = "Akses ditolak",
  message = "Anda tidak memiliki izin untuk membuka halaman ini.",
}: {
  title?: string;
  message?: string;
}) {
  return (
    <main id="main-content" className="asset-page">
      <section className="asset-panel">
        <div className="empty-state" role="alert">
          <strong>{title}</strong>
          <p>{message}</p>
          <Link href="/" className="secondary-button">
            Kembali ke Dashboard
          </Link>
        </div>
      </section>
    </main>
  );
}
