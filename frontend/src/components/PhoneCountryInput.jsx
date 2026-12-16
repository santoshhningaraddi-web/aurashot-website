import { COUNTRY_CODES } from '../utils/phone';

export default function PhoneCountryInput({
  countryCode,
  onCountryCodeChange,
  value,
  onChange,
  required = false,
  compact = false,
  id,
}) {
  const selected = COUNTRY_CODES.find((c) => c.code === countryCode) || COUNTRY_CODES[0];

  return (
    <div className="flex overflow-hidden rounded-xl border border-[#141413]/15 bg-[#FAF8F5] focus-within:border-[#C9A24D]">
      <select
        aria-label="Country Code"
        value={countryCode}
        onChange={(e) => onCountryCodeChange(e.target.value)}
        className={`border-r border-[#141413]/10 bg-stone font-mono font-bold text-[#141413] outline-none ${
          compact ? 'max-w-[96px] px-2 text-[11px]' : 'max-w-[126px] px-2.5 text-xs'
        }`}
      >
        {COUNTRY_CODES.map((c) => (
          <option key={c.code} value={c.code}>
            {c.short}
          </option>
        ))}
      </select>
      <input
        id={id}
        type="tel"
        inputMode="tel"
        required={required}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={
          countryCode === 'CUSTOM'
            ? '+CountryCode Number'
            : selected.placeholder
        }
        className={`min-w-0 w-full bg-transparent px-3 outline-none ${
          compact ? 'py-2 text-sm' : 'py-2.5 text-sm'
        }`}
      />
    </div>
  );
}
