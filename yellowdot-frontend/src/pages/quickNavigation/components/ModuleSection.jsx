/**
 * ModuleSection — one category as a panel, every module in it visible.
 * The page filters by permission and search first, so a section that reaches
 * here always has something to show.
 */
import ModuleRow from "./ModuleRow";

export default function ModuleSection({ section, favouriteIds, onVisit, onTogglePin, query }) {
  return (
    <section className="qnd-panel" style={{ "--accent": section.accent.icon }}>
      <h2>{section.label}</h2>
      <ul>
        {section.items.map((module) => (
          <ModuleRow
            key={module.id}
            module={module}
            pinned={favouriteIds.includes(module.id)}
            onVisit={onVisit}
            onTogglePin={onTogglePin}
            query={query}
          />
        ))}
      </ul>
    </section>
  );
}
