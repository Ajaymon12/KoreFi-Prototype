"use client";
// The first time staff open the phone app: put it on the home screen, then turn on alerts. Each can be skipped, and is
// asked once per phone. Design: Figma "Staff" 1.3 (884:30176) and 1.5 (884:30207).

import { useEffect, useState, type ReactNode } from "react";
import { CalendarClock, ClipboardCheck, Milk, Truck } from "lucide-react";
import { Button, Card, css, Row } from "./phoneParts";
import { canAlert, turnOnAlerts } from "./staffAlerts";
import { installed, isPhone, useInstall } from "./InstallGuide";
import { Art, staff } from "./staffParts";

const SEEN = "kf-staff-setup";
type Step = "install" | "alerts";
const seen = (): Step[] => {
  try {
    return JSON.parse(localStorage.getItem(SEEN) ?? "[]") as Step[];
  } catch {
    return [];
  }
};
/** What this phone still has to be asked. */
function nextStep(): Step | null {
  const was = seen();
  if (isPhone() && !installed() && !was.includes("install")) return "install";
  if (canAlert() && Notification.permission === "default" && !was.includes("alerts")) return "alerts";
  return null;
}

/** `manager`: signed in as one. They get alerts about counts, and nothing else yet. */
export function StaffFirstRun({ manager, children }: { manager: boolean; children: ReactNode }) {
  const [step, setStep] = useState<Step | null>(nextStep);
  const install = useInstall();
  const done = (s: Step) => {
    try {
      localStorage.setItem(SEEN, JSON.stringify([...new Set([...seen(), s])]));
    } catch {
      return setStep(null); // Private browsing: asking again would go round in circles.
    }
    setStep(nextStep());
  };
  useEffect(() => {
    const gone = () => setStep((s) => (s === "install" ? null : s));
    addEventListener("appinstalled", gone);
    return () => removeEventListener("appinstalled", gone);
  }, []);
  if (!step) return children;
  const android = /Android/i.test(navigator.userAgent);
  return step === "install" ? (
    <Setup
      title="Add KoreFi to your phone"
      detail="It opens full screen, and can send you alerts."
      actions={
        <>
          {install && <Button kind="orange" onClick={install}>Add to home screen</Button>}
          <Button kind="glass" onClick={() => done("install")}>Carry on in the browser</Button>
        </>
      }
    >
      <Card>
        {(android ? ["Open the menu ⋮ in Chrome", "Tap Add to home screen", "Tap Install, then open KoreFi"] : ["Tap Share in Safari", "Tap Add to Home Screen", "Tap Add, then open KoreFi"]).map((t, i) => (
          <div key={t} className="flex min-h-[52px] items-center gap-3">
            <span className={`${css.round} !size-7 text-[13px] font-medium`}>{i + 1}</span>
            <span className="text-[15px]">{t}</span>
          </div>
        ))}
      </Card>
    </Setup>
  ) : (
    <Setup
      title="Know when you’re needed"
      detail={manager ? "KoreFi tells you when staff share a stock count, also while it’s closed." : "KoreFi only sends an alert when there’s something for you to do."}
      actions={
        <>
          <Button kind="orange" onClick={() => void turnOnAlerts().finally(() => done("alerts"))}>Turn on alerts</Button>
          <Button kind="glass" onClick={() => done("alerts")}>Not now</Button>
        </>
      }
    >
      <Card>
        {manager ? (
          <Row icon={ClipboardCheck} title="Stock counts" detail="Who counted, and what’s low" />
        ) : (
          <>
            <Row icon={CalendarClock} title="Shifts to answer" detail="Next week, and when someone needs cover" />
            <Row icon={Milk} title="Counts to do" detail="When it’s time, with how long it takes" />
            <Row icon={Truck} title="Deliveries to check" detail="When an order is due" />
          </>
        )}
      </Card>
    </Setup>
  );
}

const Setup = ({ title, detail, actions, children }: { title: string; detail: string; actions: ReactNode; children: ReactNode }) => (
  <div className={staff.screen} style={{ paddingTop: "env(safe-area-inset-top)" }}>
    <div className={`${staff.scroll} px-4 pt-12 pb-4`}>
      <div className="flex flex-col items-center gap-2 pb-6 text-center">
        <Art name="korefi-chef" size={104} />
        <h1 className="text-[28px] leading-[1.2] font-medium tracking-[-0.02em] text-balance text-[#1f1c1a]">{title}</h1>
        <p className="text-[16px] leading-[1.45] text-balance text-[#6f6f6f]">{detail}</p>
      </div>
      {children}
    </div>
    <div className={`${css.bottom} flex flex-col gap-2.5`}>{actions}</div>
  </div>
);
