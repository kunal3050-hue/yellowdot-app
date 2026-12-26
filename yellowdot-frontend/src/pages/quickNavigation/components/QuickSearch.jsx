/**
 * QuickSearch — filters the module panels below as the user types.
 * "/" focuses it, Enter opens the first match, Escape clears it.
 *
 * It finds pages only. Ctrl+K / Cmd+K is left alone on purpose: that is the
 * app-wide command palette (Topbar.jsx).
 */
import { useEffect, useRef } from "react";
import SearchBar from "../../../components/ui/SearchBar";

export default function QuickSearch({ query, onQueryChange, onSubmit }) {
  const inputRef = useRef(null);

  useEffect(() => {
    function handleKey(e) {
      const el = document.activeElement;
      if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(el?.tagName) && !el?.isContentEditable) {
        e.preventDefault();
        inputRef.current?.focus();
      }
      if (e.key === "Escape" && el === inputRef.current) {
        onQueryChange("");
        inputRef.current?.blur();
      }
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onQueryChange]);

  return (
    <form className="qnd-search" role="search" aria-label="Find a page" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
      <SearchBar
        ref={inputRef}
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        onClear={() => onQueryChange("")}
        placeholder="Find a page, like attendance or billing"
        size="lg"
      />
      {!query && <kbd aria-hidden="true">/</kbd>}
    </form>
  );
}
