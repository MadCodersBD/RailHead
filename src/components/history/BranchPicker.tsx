import { Check, ChevronDown } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { BranchInfo } from "@/types/ipc";

interface BranchPickerProps {
  value: string | null;
  branches: BranchInfo[];
  onChange: (branch: string | null) => void;
}

const ALL_BRANCHES = "All branches";
const LIST_ID = "branch-picker-list";

/** A branch dropdown with type-to-filter; a native select cannot search. */
export function BranchPicker({ value, branches, onChange }: BranchPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const activeRef = useRef<HTMLLIElement>(null);

  const needle = query.trim().toLowerCase();
  const matches = branches
    .map((b) => b.name)
    .filter((name) => name.toLowerCase().includes(needle));
  // "All branches" leads the list until the user starts searching.
  const options: (string | null)[] = needle ? matches : [null, ...matches];

  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [active, open]);

  const show = () => {
    setQuery("");
    setActive(value ? branches.findIndex((b) => b.name === value) + 1 : 0);
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };
  const choose = (branch: string | null) => {
    close();
    onChange(branch);
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((i) => Math.max(0, Math.min(options.length - 1, i + step)));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (active < options.length) choose(options[active]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  };

  return (
    <div
      className="relative"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label="Filter by branch"
        aria-haspopup="listbox"
        aria-expanded={open}
        title={value ?? ALL_BRANCHES}
        onClick={() => (open ? close() : show())}
        className="flex max-w-[220px] items-center gap-1.5 rounded-[4px] border px-2 py-1 text-xs"
        style={{
          backgroundColor: "var(--bg-input)",
          borderColor: "var(--border-hairline)",
          color: "var(--ink-primary)",
        }}
      >
        <span className="truncate">{value ?? ALL_BRANCHES}</span>
        <ChevronDown className="h-3 w-3 shrink-0" />
      </button>

      {open && (
        <div
          className="absolute top-full right-0 z-30 mt-1 w-72 rounded-[6px] border p-1.5 shadow-2xl"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-strong)",
          }}
        >
          <input
            type="text"
            role="combobox"
            aria-label="Search branches to filter by"
            aria-expanded="true"
            aria-controls={LIST_ID}
            aria-activedescendant={active < options.length ? `${LIST_ID}-${active}` : undefined}
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Search branches…"
            className="w-full rounded-[4px] border px-2 py-1 text-xs"
            style={{
              backgroundColor: "var(--bg-input)",
              borderColor: "var(--border-hairline)",
              color: "var(--ink-primary)",
            }}
          />
          <ul id={LIST_ID} role="listbox" className="mt-1 max-h-80 overflow-y-auto">
            {options.map((option, index) => (
              <li
                key={option ?? ""}
                id={`${LIST_ID}-${index}`}
                ref={index === active ? activeRef : undefined}
                role="option"
                aria-selected={option === value}
                // Keep focus in the search box so the list does not close first.
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(option)}
                className="flex cursor-pointer items-center gap-1.5 rounded-[4px] px-2 py-1 text-xs"
                style={{
                  backgroundColor: index === active ? "var(--bg-elevated)" : "transparent",
                  color: "var(--ink-primary)",
                }}
              >
                <Check
                  className={`h-3 w-3 shrink-0 ${option === value ? "" : "invisible"}`}
                />
                <span className="truncate" title={option ?? ALL_BRANCHES}>
                  {option ?? ALL_BRANCHES}
                </span>
              </li>
            ))}
          </ul>
          {options.length === 0 && (
            <p className="px-2 py-1 text-[11px]" style={{ color: "var(--ink-muted)" }}>
              No matching branches
            </p>
          )}
        </div>
      )}
    </div>
  );
}
