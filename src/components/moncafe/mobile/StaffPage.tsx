"use client";
import dynamic from "next/dynamic";
import { Opening } from "./Summary";

// The day starts from what this phone remembers, so it's only drawn in the browser.
const StaffApp = dynamic(() => import("./StaffApp").then((m) => m.StaffApp), { ssr: false, loading: Opening });
export const StaffPage = () => <StaffApp />;
