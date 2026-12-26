/**
 * Switch — the canonical on/off control.
 *
 * The markup and classes are the ones Settings has used since it was built;
 * this lifts them out of that one page so every module uses the same switch
 * instead of rolling its own. Use it for a genuine binary ("can this role
 * open this page?", "send daily digests"), not for picking several things
 * out of a set — that is what checkboxes are for.
 *
 * @prop {boolean}  checked
 * @prop {function} onChange   receives the next boolean
 * @prop {boolean}  disabled
 * @prop {string}   label      accessible name (required when no visible label)
 * @prop {string}   className
 */
export default function Switch({ checked, onChange, disabled = false, label, className = "", ...rest }) {
  return (
    <label className={`yd-switch ${className}`}>
      <input
        type="checkbox"
        role="switch"
        checked={Boolean(checked)}
        disabled={disabled}
        aria-label={label}
        onChange={e => onChange?.(e.target.checked)}
        {...rest}
      />
      <span className="yd-switch-track" />
      <span className="yd-switch-thumb" />
    </label>
  );
}
