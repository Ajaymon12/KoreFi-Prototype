"use client";
import dynamic from "next/dynamic";

// The day starts from what this phone remembers, so it's only drawn in the browser.
const StaffApp = dynamic(() => import("./StaffApp").then((m) => m.StaffApp), { ssr: false, loading: () => <main className="fixed inset-0 bg-white" /> });
export const StaffPage = () => <StaffApp />;
