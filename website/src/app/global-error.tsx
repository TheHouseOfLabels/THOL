"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#FFFFFF",
          color: "#141210",
          fontFamily: '"Inter", "Roboto", system-ui, sans-serif',
          padding: "24px",
        }}
      >
        <main
          style={{
            maxWidth: "480px",
            width: "100%",
            textAlign: "center",
            border: "1px solid #E6E2DC",
            borderRadius: "12px",
            backgroundColor: "#FFFFFF",
            padding: "40px 28px",
          }}
        >
          <p
            style={{
              margin: 0,
              fontSize: "11px",
              fontWeight: 600,
              letterSpacing: "0.06em",
              textTransform: "uppercase",
              color: "#7A561E",
            }}
          >
            The House Of Labels
          </p>
          <h1
            style={{
              marginTop: "10px",
              marginBottom: "12px",
              fontSize: "28px",
              fontWeight: 700,
              letterSpacing: "-0.02em",
            }}
          >
            Unable to Display Page
          </h1>
          <p
            style={{
              margin: 0,
              fontSize: "14px",
              lineHeight: 1.6,
              color: "#504941",
            }}
          >
            A temporary application error occurred. Please reload this page or
            try again shortly.
          </p>
          {error.digest && (
            <p
              style={{
                marginTop: "10px",
                fontSize: "11px",
                color: "#665E55",
                fontFamily: "monospace",
              }}
            >
              Ref: {error.digest}
            </p>
          )}
          <div style={{ marginTop: "24px" }}>
            <button
              type="button"
              onClick={reset}
              style={{
                cursor: "pointer",
                borderRadius: "8px",
                border: "none",
                backgroundColor: "#141210",
                color: "#FFFFFF",
                padding: "12px 28px",
                fontSize: "12px",
                fontWeight: 600,
                letterSpacing: "0.06em",
                textTransform: "uppercase",
              }}
            >
              Reload Page
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
