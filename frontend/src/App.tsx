import { useEffect, useState } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { MonitorX } from "lucide-react";
import Nav from "./components/layout/Nav";
import Overview from "./pages/Overview";
import Analysis from "./pages/Analysis";
import Archive from "./pages/Archive";
import Architecture from "./pages/Architecture";

const MIN_WIDTH = 1280;

function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState(() => window.innerWidth >= MIN_WIDTH);
  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth >= MIN_WIDTH);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return isDesktop;
}

function DesktopOnly() {
  return (
    <div className="grid min-h-screen place-items-center bg-surface-container-lowest px-xl text-center">
      <div className="max-w-md">
        <MonitorX size={48} className="mx-auto mb-lg text-on-surface-variant" strokeWidth={1.5} />
        <h1 className="font-display text-headline-sm text-on-surface">Desktop viewing recommended</h1>
        <p className="mt-md font-body text-body-sm text-on-surface-variant">
          This tool is designed for desktop viewing. Please use a larger screen for the best experience.
        </p>
      </div>
    </div>
  );
}

export default function App() {
  const isDesktop = useIsDesktop();
  if (!isDesktop) return <DesktopOnly />;

  return (
    <BrowserRouter>
      <div className="min-h-screen bg-surface">
        <Nav />
        <Routes>
          <Route path="/" element={<Overview />} />
          <Route path="/analysis" element={<Analysis />} />
          <Route path="/archive" element={<Archive />} />
          <Route path="/architecture" element={<Architecture />} />
        </Routes>
      </div>
    </BrowserRouter>
  );
}
