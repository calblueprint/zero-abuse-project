"use client";

import { useId, useState, useSyncExternalStore } from "react";
import styled from "styled-components";
import { Hint, Section, SectionTitle } from "./styles";

type Appearance = "light" | "dark" | "system";
const STORAGE_KEY = "atlas.profile.appearance";
const OPTIONS = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "Match system" },
] as const;

function isAppearance(value: string | null): value is Appearance {
  return value === "light" || value === "dark" || value === "system";
}

// Subscribe to browser preferences without reading browser APIs during SSR.
let temporaryPreference: Appearance | null = null;
const CHANGE_EVENT = "atlas-profile-appearance-change";
function subscribePreference(notify: () => void) {
  const sync = () => {
    temporaryPreference = null;
    notify();
  };
  window.addEventListener("storage", sync);
  window.addEventListener(CHANGE_EVENT, notify);
  return () => {
    window.removeEventListener("storage", sync);
    window.removeEventListener(CHANGE_EVENT, notify);
  };
}
function readPreference(): Appearance {
  if (temporaryPreference) return temporaryPreference;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return isAppearance(saved) ? saved : "light";
  } catch {
    return "light";
  }
}
function subscribeSystem(notify: () => void) {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}
function readSystemDark() {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}
const serverPreference = (): Appearance => "light";
const serverSystemDark = () => false;

export function useProfileAppearance() {
  const selected = useSyncExternalStore(
    subscribePreference,
    readPreference,
    serverPreference,
  );
  const systemDark = useSyncExternalStore(
    subscribeSystem,
    readSystemDark,
    serverSystemDark,
  );
  const [storageError, setStorageError] = useState(false);
  const select = (value: Appearance) => {
    try {
      localStorage.setItem(STORAGE_KEY, value);
      temporaryPreference = null;
      setStorageError(false);
    } catch {
      temporaryPreference = value;
      setStorageError(true);
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  };
  return {
    selected,
    resolved:
      selected === "system" ? (systemDark ? "dark" : "light") : selected,
    select,
    storageError,
  };
}

export default function AppearanceCard({
  appearance,
}: {
  appearance: ReturnType<typeof useProfileAppearance>;
}) {
  const id = useId();
  return (
    <Section aria-labelledby={id}>
      <SectionTitle id={id}>Appearance</SectionTitle>
      <Segments role="radiogroup" aria-labelledby={id}>
        {OPTIONS.map(option => (
          <Option
            key={option.value}
            $selected={appearance.selected === option.value}
          >
            <input
              type="radio"
              name={`${id}-appearance`}
              value={option.value}
              checked={appearance.selected === option.value}
              onChange={() => appearance.select(option.value)}
            />
            {option.label}
          </Option>
        ))}
      </Segments>
      <Hint>Applies to your profile. Saved on this browser.</Hint>
      {appearance.storageError && (
        <Hint role="status">
          Your browser couldn’t save this preference. It will reset when you
          reload.
        </Hint>
      )}
    </Section>
  );
}

const Segments = styled.div`
  display: flex;
  flex-wrap: wrap;
  width: fit-content;
  max-width: 100%;
  gap: 2px;
  padding: 3px;
  border-radius: 999px;
  background: var(--profile-track);
`;
const Option = styled.label<{ $selected: boolean }>`
  position: relative;
  padding: 6px 14px;
  border-radius: 999px;
  background: ${({ $selected }) => ($selected ? "var(--profile-surface)" : "transparent")};
  color: ${({ $selected }) => ($selected ? "var(--profile-text)" : "var(--profile-muted)")};
  box-shadow: ${({ $selected }) => ($selected ? "0 1px 2px rgba(0,0,0,.06)" : "none")};
  font-size: 13px;
  line-height: 18px;
  cursor: pointer;
  input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: pointer;
  }
  &:has(input:focus-visible) {
    outline: 2px solid #2f66d6;
    outline-offset: 2px;
  }
`;
