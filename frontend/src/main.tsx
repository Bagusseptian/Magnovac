import { Component, StrictMode, type ErrorInfo, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/tokens.css";
import "./styles/app.css";
import App from "./App";

/** Jaring pengaman: kesalahan tampilan tidak boleh membuat layar kosong saat kondisi darurat. */
class AppErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Magnovac UI error:", error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="app-crash-screen" role="alert">
        <h1>Tampilan mengalami gangguan</h1>
        <p>
          Data Anda aman. Muat ulang halaman untuk melanjutkan. Untuk informasi resmi, buka{" "}
          <a href="https://magma.esdm.go.id" target="_blank" rel="noreferrer">
            magma.esdm.go.id
          </a>
          .
        </p>
        <button type="button" className="admin-btn is-active" onClick={() => window.location.reload()}>
          Muat ulang
        </button>
        <details>
          <summary>Detail teknis</summary>
          <pre>{String(this.state.error?.message || this.state.error)}</pre>
        </details>
      </div>
    );
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>
);
