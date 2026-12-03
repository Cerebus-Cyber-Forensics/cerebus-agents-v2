import React, { useCallback, useEffect, useRef, useState } from 'react';
import { APIProvider, useMapsLibrary } from '@vis.gl/react-google-maps';
import { Loader2, MapPin, Search } from 'lucide-react';
import { FIELD_LIMITS } from '../types';

export interface ParsedResidentialAddress {
  residentialAddress: string;
  streetNumber: string;
  streetName: string;
  suburb: string;
  townCity: string;
  postalCode: string;
  province: string;
}

interface ResidentialAddressAutocompleteProps {
  value: string;
  onChange: (value: string) => void;
  onAddressParsed: (parsed: ParsedResidentialAddress) => void;
  required?: boolean;
  disabled?: boolean;
  invalid?: boolean;
}

interface PlaceAddressComponent {
  types?: string[];
  longText?: string | null;
  shortText?: string | null;
}

interface PlaceDetailsResult {
  formattedAddress?: string | null;
  addressComponents?: PlaceAddressComponent[];
  fetchFields: (options: { fields: string[] }) => Promise<unknown>;
}

interface PlacePredictionLike {
  placeId?: string;
  text?: { text?: string; toString?: () => string };
  mainText?: { text?: string };
  secondaryText?: { text?: string };
  toPlace: () => PlaceDetailsResult;
}

interface PlacesAutocompleteSuggestion {
  placePrediction?: PlacePredictionLike | null;
}

interface PlacesSessionToken {}

interface PlacesAutocompleteRequest {
  input: string;
  sessionToken: PlacesSessionToken;
  region?: string;
  language?: string;
  internalUsageAttributionIds?: string[];
}

interface PlacesLibraryLike {
  AutocompleteSessionToken: new () => PlacesSessionToken;
  AutocompleteSuggestion: {
    fetchAutocompleteSuggestions: (
      request: PlacesAutocompleteRequest,
    ) => Promise<{ suggestions?: PlacesAutocompleteSuggestion[] }>;
  };
}

function extractAddressComponent(
  components: PlaceAddressComponent[] | undefined,
  types: string[],
): string {
  if (!components || components.length === 0) return '';
  for (const targetType of types) {
    const match = components.find((comp) => comp.types?.includes(targetType));
    if (match) {
      return (match.longText || match.shortText || '').trim();
    }
  }
  return '';
}

function isQuotaError(err: unknown): boolean {
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : JSON.stringify(err ?? '');
  const lower = msg.toLowerCase();
  return (
    lower.includes('overquotamaperror') ||
    lower.includes('quotaexceedederror') ||
    lower.includes('over_query_limit') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('429')
  );
}

function PlacesAutocompleteInner({
  value,
  onChange,
  onAddressParsed,
  required = false,
  disabled = false,
  invalid = false,
}: ResidentialAddressAutocompleteProps) {
  const placesLib = useMapsLibrary('places') as unknown as
    | PlacesLibraryLike
    | null;
  const containerRef = useRef<HTMLDivElement>(null);
  const sessionTokenRef = useRef<PlacesSessionToken | null>(null);
  const requestSeqRef = useRef(0);
  const skipNextFetchRef = useRef(false);

  const [suggestions, setSuggestions] = useState<
    PlacesAutocompleteSuggestion[]
  >([]);
  const [loading, setLoading] = useState(false);
  const [fetchingDetails, setFetchingDetails] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }

    const trimmed = value.trim();
    if (!placesLib || disabled || trimmed.length < 3) {
      setSuggestions([]);
      setLoading(false);
      return;
    }

    const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
    if (!sessionTokenRef.current) {
      sessionTokenRef.current = new AutocompleteSessionToken();
    }

    const seq = ++requestSeqRef.current;
    const timer = window.setTimeout(() => {
      setLoading(true);
      const request: PlacesAutocompleteRequest = {
        input: trimmed,
        sessionToken: sessionTokenRef.current!,
        region: 'za',
        language: 'en',
        internalUsageAttributionIds: ['gmp_git_agentskills_v1'],
      };

      AutocompleteSuggestion.fetchAutocompleteSuggestions(request)
        .then((res) => {
          if (seq !== requestSeqRef.current) return;
          const next = res.suggestions || [];
          setSuggestions(next);
          setDropdownOpen(next.length > 0);
          setHighlightedIndex(-1);
          setLoading(false);
        })
        .catch((err: unknown) => {
          if (seq !== requestSeqRef.current) return;
          if (isQuotaError(err)) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
          setSuggestions([]);
          setDropdownOpen(false);
          setLoading(false);
        });
    }, 250);

    return () => {
      window.clearTimeout(timer);
    };
  }, [placesLib, value, disabled]);

  const handleSelectSuggestion = useCallback(
    async (suggestion: PlacesAutocompleteSuggestion) => {
      if (!placesLib || !suggestion.placePrediction) return;
      setFetchingDetails(true);
      try {
        const place = suggestion.placePrediction.toPlace();
        await place.fetchFields({
          fields: ['addressComponents', 'formattedAddress'],
        });

        const formattedAddress =
          place.formattedAddress ||
          suggestion.placePrediction.text?.text ||
          suggestion.placePrediction.text?.toString?.() ||
          value;

        const components = place.addressComponents;
        const parsed: ParsedResidentialAddress = {
          residentialAddress: formattedAddress,
          streetNumber: extractAddressComponent(components, ['street_number']),
          streetName: extractAddressComponent(components, ['route']),
          suburb: extractAddressComponent(components, [
            'sublocality_level_1',
            'sublocality',
            'neighborhood',
            'sublocality_level_2',
          ]),
          townCity: extractAddressComponent(components, [
            'locality',
            'postal_town',
            'administrative_area_level_2',
          ]),
          postalCode: extractAddressComponent(components, ['postal_code']),
          province: extractAddressComponent(components, [
            'administrative_area_level_1',
          ]),
        };

        skipNextFetchRef.current = true;
        sessionTokenRef.current = null;
        setSuggestions([]);
        setDropdownOpen(false);
        setHighlightedIndex(-1);
        onAddressParsed(parsed);
      } catch (err) {
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setDropdownOpen(false);
      } finally {
        setFetchingDetails(false);
      }
    },
    [placesLib, onAddressParsed, value],
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!dropdownOpen || suggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        prev < suggestions.length - 1 ? prev + 1 : 0,
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        prev > 0 ? prev - 1 : suggestions.length - 1,
      );
    } else if (e.key === 'Enter' && highlightedIndex >= 0) {
      e.preventDefault();
      const target = suggestions[highlightedIndex];
      if (target) {
        void handleSelectSuggestion(target);
      }
    } else if (e.key === 'Escape') {
      setDropdownOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          required={required}
          disabled={disabled}
          maxLength={FIELD_LIMITS.residentialAddress}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
          }}
          onFocus={() => {
            if (suggestions.length > 0) setDropdownOpen(true);
          }}
          onKeyDown={handleKeyDown}
          autoComplete="off"
          placeholder="Start typing your street address to autocomplete..."
          className={`w-full pl-9 pr-9 py-2 text-sm border rounded-lg bg-white disabled:bg-slate-50 disabled:text-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-600 ${
            invalid ? 'border-red-400 ring-1 ring-red-300' : 'border-slate-200'
          }`}
        />
        {(loading || fetchingDetails) && (
          <Loader2 className="w-4 h-4 text-slate-400 animate-spin absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        )}
      </div>

      {dropdownOpen && suggestions.length > 0 && (
        <ul
          role="listbox"
          className="absolute z-40 mt-1 w-full bg-white border border-slate-200 rounded-lg shadow-lg max-h-60 overflow-y-auto divide-y divide-slate-100"
        >
          {suggestions.map((suggestion, index) => {
            const pred = suggestion.placePrediction;
            if (!pred) return null;
            const mainText = pred.mainText?.text || pred.text?.text || '';
            const secondaryText = pred.secondaryText?.text || '';
            const isActive = index === highlightedIndex;
            return (
              <li key={pred.placeId || index} role="option" aria-selected={isActive}>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    void handleSelectSuggestion(suggestion);
                  }}
                  className={`w-full text-left px-3 py-2.5 flex items-start gap-2.5 text-sm transition-colors cursor-pointer ${
                    isActive ? 'bg-blue-50 text-[#0812B8]' : 'hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <MapPin className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-medium truncate">{mainText}</div>
                    {secondaryText && (
                      <div className="text-xs text-slate-500 truncate">
                        {secondaryText}
                      </div>
                    )}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function ResidentialAddressAutocomplete(
  props: ResidentialAddressAutocompleteProps,
) {
  const apiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();

  if (!apiKey) {
    return (
      <input
        type="text"
        required={props.required}
        disabled={props.disabled}
        maxLength={FIELD_LIMITS.residentialAddress}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        placeholder="Enter full residential address"
        className={`w-full px-3 py-2 text-sm border rounded-lg bg-white disabled:bg-slate-50 disabled:text-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-600 ${
          props.invalid ? 'border-red-400 ring-1 ring-red-300' : 'border-slate-200'
        }`}
      />
    );
  }

  return (
    <APIProvider apiKey={apiKey}>
      <PlacesAutocompleteInner {...props} />
    </APIProvider>
  );
}
