import { countryCode } from '../../lib/trip-presentation';
export default function CountryFlag({ country, className = '' }: { country: string; className?: string }) {
  const code = countryCode(country);
  const vertical: Record<string, string[]> = { IT: ['#009246', '#fff', '#ce2b37'], FR: ['#002395', '#fff', '#ed2939'], IE: ['#169b62', '#fff', '#ff883e'], BE: ['#111', '#fdda24', '#ef3340'] };
  const horizontal: Record<string, string[]> = { DE: ['#111', '#d00', '#ffce00'], NL: ['#ae1c28', '#fff', '#21468b'], AT: ['#ed2939', '#fff', '#ed2939'], HU: ['#ce2939', '#fff', '#477050'] };
  let artwork;
  if (code && vertical[code]) artwork = vertical[code].map((color, index) => <rect key={color} x={index * 20} width="20" height="40" fill={color} />);
  else if (code && horizontal[code]) artwork = horizontal[code].map((color, index) => <rect key={index} y={index * 40 / 3} width="60" height={40 / 3 + .2} fill={color} />);
  else if (code === 'ES') artwork = <><rect width="60" height="40" fill="#aa151b" /><rect y="10" width="60" height="20" fill="#f1bf00" /></>;
  else if (code === 'GR') artwork = <><rect width="60" height="40" fill="white" />{[0, 2, 4, 6, 8].map(row => <rect key={row} y={row * 40 / 9} width="60" height={40 / 9} fill="#0d5eaf" />)}<rect width="22" height="22" fill="#0d5eaf" /><path d="M0 11h22M11 0v22" stroke="white" strokeWidth="4.4" /></>;
  else if (code === 'CH') artwork = <><rect width="60" height="40" fill="#d52b1e" /><path d="M18 20h24M30 8v24" stroke="white" strokeWidth="8" /></>;
  else if (code === 'JP') artwork = <><rect width="60" height="40" fill="white" /><circle cx="30" cy="20" r="11" fill="#bc002d" /></>;
  else if (code === 'PL') artwork = <><rect width="60" height="20" fill="white" /><rect y="20" width="60" height="20" fill="#dc143c" /></>;
  else if (code === 'GB') artwork = <><rect width="60" height="40" fill="#012169" /><path d="M0 0l60 40M60 0L0 40" stroke="white" strokeWidth="9" /><path d="M0 0l60 40M60 0L0 40" stroke="#c8102e" strokeWidth="3" /><path d="M30 0v40M0 20h60" stroke="white" strokeWidth="13" /><path d="M30 0v40M0 20h60" stroke="#c8102e" strokeWidth="7" /></>;
  if (!artwork) return <svg className={className} viewBox="0 0 60 40" role="img" aria-label={country || 'Destination'}><rect width="60" height="40" rx="5" fill="#dce8d8" /><circle cx="30" cy="20" r="13" fill="none" stroke="#315b43" strokeWidth="2" /><path d="M17 20h26M30 7c-9 8-9 18 0 26M30 7c9 8 9 18 0 26" fill="none" stroke="#315b43" strokeWidth="1.5" /></svg>;
  return <svg className={className} viewBox="0 0 60 40" role="img" aria-label={`${country} flag`}>{artwork}</svg>;
}
