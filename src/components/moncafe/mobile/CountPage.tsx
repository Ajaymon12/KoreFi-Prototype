"use client";
import dynamic from "next/dynamic";

// The count starts from what this phone remembers, so it's only drawn in the browser.
const CountApp = dynamic(() => import("./CountApp").then((m) => m.CountApp), { ssr: false, loading: () => <main className="fixed inset-0 bg-white" /> });
export const CountPage = () => <CountApp />;
