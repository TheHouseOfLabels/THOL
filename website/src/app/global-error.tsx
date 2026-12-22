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
          backgroundColor: "#FAF7F2",
          color: "#161412",
          fontFamily: "system-ui, -apple-system, sans-serif",
          padding: "24px",
        }}
      >
        <main
          style={{
            maxWidth: "480px",
            width: "100%",
            textAlign: "center",
            border: "1px solid #E5DDD2",
            borderRadius: "20px",
            backgroundColor: "#FFFFFF",
            padding: "40px 28px",
          }}
        >
          <p
            style={{
              margin: 0,
              fontSize: "11px",
              fontWeight: 600,
              letterSpacing: "0.24em",
              textTransform: "uppercase",
              color: "#B68B46",
            }}
          >
            The House Of Labels
          </p>
          <h1
            style={{
              marginTop: "10px",
              marginBottom: "12px",
              fontSize: "30px",
              fontWeight: 400,
            }}
          >
            Unable to Display Page
          </h1>
          <p
            style={{
              margin: 0,
              fontSize: "14px",
              lineHeight: 1.6,
              color: "#575049",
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
                color: "#787067",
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
                borderRadius: "9999px",
                border: "none",
                backgroundColor: "#12100E",
                color: "#FAF7F2",
                padding: "12px 28px",
                fontSize: "12px",
                fontWeight: 600,
                letterSpacing: "0.14em",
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
