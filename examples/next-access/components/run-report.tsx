"use client";
import { ProtectedAction, useAccess } from "@asafarim/access-control/react";
import { useState } from "react";

export function RunReport() {
  const { refresh } = useAccess();
  const [result, setResult] = useState("");
  async function run() {
    const response = await fetch("/api/reports", { method: "POST" });
    const body = (await response.json()) as { report?: string };
    setResult(body.report ?? "The server refused this.");
    await refresh(); // the limit may be reached now
  }
  return (
    <>
      <ProtectedAction action="report.run">
        <button type="button" onClick={() => void run()}>
          Run a report
        </button>
      </ProtectedAction>
      <p role="status">{result}</p>
    </>
  );
}
