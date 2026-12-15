import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { recordResumePoint, readResumePoint, clearResumePoint, RESUME_CHANGE_EVENT, type ResumePoint } from "@/lib/resume";

/**
 * Record the current location as the resume point on every navigation. Mount
 * this once inside the authenticated shell. It stores only real work pages
 * (see resume.ts), so navigation pages never overwrite a useful resume target.
 */
export function useRecordResume(): void {
  const [location] = useLocation();
  useEffect(() => {
    recordResumePoint(window.location.pathname + window.location.search);
  }, [location]);
}

/**
 * Read the saved resume point and keep it fresh as the user moves around or
 * dismisses it. `isHere` is true when the saved location is the page you are
 * already on, so callers can hide a "continue" affordance that would go nowhere.
 */
export function useResumePoint(): { point: ResumePoint | null; isHere: boolean; clear: () => void } {
  const [location] = useLocation();
  const [point, setPoint] = useState<ResumePoint | null>(() => readResumePoint());

  useEffect(() => {
    const update = () => setPoint(readResumePoint());
    update();
    window.addEventListener(RESUME_CHANGE_EVENT, update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener(RESUME_CHANGE_EVENT, update);
      window.removeEventListener("storage", update);
    };
  }, [location]);

  const here = point ? point.loc.split("?")[0] === location.split("?")[0] : false;
  return { point, isHere: here, clear: () => { clearResumePoint(); setPoint(null); } };
}
