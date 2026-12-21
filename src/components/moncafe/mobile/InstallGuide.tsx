"use client";
// How to put KoreFi on the home screen. Android can do it in one tap; iPhones need Safari's Share menu.

import { useEffect, useState } from "react";
import { Smartphone } from "lucide-react";
import { Button, Card, Row, Sheet } from "./phoneParts";

type InstallEvent = Event & { prompt: () => Promise<unknown>; userChoice: Promise<{ outcome: string }> };
const installed = () => matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
const isPhone = () => /iPhone|iPad|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));

export function InstallGuide() {
  const [show, setShow] = useState(() => isPhone() && !installed());
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState<InstallEvent | null>(null);
  useEffect(() => {
    const offer = (e: Event) => {
      e.preventDefault();
      setReady(e as InstallEvent);
    };
    const gone = () => setShow(false);
    addEventListener("beforeinstallprompt", offer);
    addEventListener("appinstalled", gone);
    return () => {
      removeEventListener("beforeinstallprompt", offer);
      removeEventListener("appinstalled", gone);
    };
  }, []);
  if (!show) return null;
  const android = /Android/i.test(navigator.userAgent);
  const steps = android ? ["Open the menu ⋮ in Chrome", "Tap Add to home screen", "Tap Install"] : ["Open this page in Safari", "Tap Share, the square with an arrow", "Tap Add to Home Screen, then Add"];
  return (
    <>
      <Card>
        <Row icon={Smartphone} title="Add KoreFi to your home screen" detail="Opens like an app" onClick={() => setOpen(true)} />
      </Card>
      {open && (
        <Sheet title="Add KoreFi to your home screen" detail={ready ? "It opens like an app." : "It takes three taps."} onClose={() => setOpen(false)}>
          {ready ? (
            <Button
              kind="dark"
              onClick={async () => {
                await ready.prompt();
                await ready.userChoice;
                setReady(null);
                setOpen(false);
              }}
            >
              Add to home screen
            </Button>
          ) : (
            <>
              <Card>
                {steps.map((s, i) => (
                  <Row key={s} title={`${i + 1}. ${s}`} />
                ))}
              </Card>
              {!android && <p className="text-[14px] text-[#6f6f6f]">You’ll sign in once more when you open it from there.</p>}
              <Button kind="dark" onClick={() => setOpen(false)}>
                Got it
              </Button>
            </>
          )}
        </Sheet>
      )}
    </>
  );
}
