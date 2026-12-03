import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';

interface SearchableSelectProps {
  value: string;
  options: string[];
  onChange: (value: string) => void;
  disabledOptions?: Set<string>;
  disabledBadgeText?: string;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  disabled?: boolean;
  invalid?: boolean;
  mono?: boolean;
  uppercase?: boolean;
  ariaLabel?: string;
}

export function SearchableSelect({
  value,
  options,
  onChange,
  disabledOptions,
  disabledBadgeText = 'assigned',
  placeholder = 'Select an option',
  searchPlaceholder = 'Search...',
  emptyMessage = 'No matching options found',
  disabled = false,
  invalid = false,
  mono = false,
  uppercase = false,
  ariaLabel,
}: SearchableSelectProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const normalizedOptions = useMemo(() => {
    const set = new Set<string>(options);
    if (value && !set.has(value)) {
      return [value, ...options];
    }
    return options;
  }, [options, value]);

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return normalizedOptions;
    return normalizedOptions.filter((opt) => opt.toLowerCase().includes(q));
  }, [normalizedOptions, query]);

  const availableCount = useMemo(() => {
    if (!disabledOptions || disabledOptions.size === 0) {
      return normalizedOptions.length;
    }
    return normalizedOptions.filter((opt) => !disabledOptions.has(opt)).length;
  }, [normalizedOptions, disabledOptions]);

  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 10);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [query, isOpen]);

  const handleSelect = (option: string) => {
    if (disabledOptions?.has(option)) return;
    onChange(option);
    setIsOpen(false);
    setQuery('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        filteredOptions.length === 0
          ? 0
          : Math.min(prev + 1, filteredOptions.length - 1),
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredOptions[highlightedIndex];
      if (target && !disabledOptions?.has(target)) {
        handleSelect(target);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
      setQuery('');
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        onClick={() => {
          if (disabled) return;
          setIsOpen((prev) => !prev);
        }}
        className={`w-full px-3 py-2 text-sm border rounded-lg bg-white text-left flex items-center justify-between gap-2 transition-colors focus:outline-none focus:ring-2 focus:ring-blue-600 ${
          disabled
            ? 'bg-slate-50 text-slate-600 cursor-not-allowed border-slate-200'
            : 'cursor-pointer hover:border-slate-300'
        } ${invalid ? 'border-red-400 ring-1 ring-red-300' : 'border-slate-200'} ${
          value && mono ? 'font-mono' : ''
        } ${value && uppercase ? 'uppercase' : ''}`}
      >
        <span className={value ? 'text-slate-900 truncate' : 'text-slate-400 truncate'}>
          {value || placeholder}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isOpen && !disabled && (
        <div className="absolute left-0 right-0 top-full mt-1 z-40 bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden">
          <div className="p-2 border-b border-slate-100 bg-slate-50/70">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={searchPlaceholder}
                className={`w-full pl-8 pr-7 py-1.5 text-xs border border-slate-200 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                  mono ? 'font-mono' : ''
                } ${uppercase ? 'uppercase placeholder:normal-case' : ''}`}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          <ul
            role="listbox"
            className="max-h-56 overflow-y-auto py-1 divide-y divide-slate-50"
          >
            {filteredOptions.length === 0 ? (
              <li className="px-3 py-3 text-xs text-slate-500 text-center">
                {emptyMessage}
              </li>
            ) : (
              filteredOptions.map((opt, idx) => {
                const isSelected = opt === value;
                const isOptionDisabled = Boolean(disabledOptions?.has(opt));
                const isHighlighted = idx === highlightedIndex && !isOptionDisabled;
                return (
                  <li
                    key={opt}
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={isOptionDisabled}
                  >
                    <button
                      type="button"
                      disabled={isOptionDisabled}
                      onMouseEnter={() => {
                        if (!isOptionDisabled) setHighlightedIndex(idx);
                      }}
                      onClick={() => handleSelect(opt)}
                      className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors ${
                        mono ? 'font-mono' : ''
                      } ${uppercase ? 'uppercase' : ''} ${
                        isOptionDisabled
                          ? 'bg-slate-50 text-slate-400 cursor-not-allowed'
                          : isSelected
                            ? 'bg-blue-50 text-[#0812B8] font-semibold cursor-pointer'
                            : isHighlighted
                              ? 'bg-slate-100 text-slate-900 cursor-pointer'
                              : 'text-slate-700 hover:bg-slate-50 cursor-pointer'
                      }`}
                    >
                      <span className="truncate">{opt}</span>
                      {isOptionDisabled ? (
                        <span className="normal-case font-sans text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-200/80 text-slate-500 shrink-0">
                          {disabledBadgeText}
                        </span>
                      ) : (
                        isSelected && (
                          <Check className="w-3.5 h-3.5 text-[#0812B8] shrink-0" />
                        )
                      )}
                    </button>
                  </li>
                );
              })
            )}
          </ul>

          <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-100 text-[11px] text-slate-500 flex items-center justify-between">
            <span>
              {disabledOptions && disabledOptions.size > 0
                ? `${filteredOptions.length} of ${normalizedOptions.length} shown · ${availableCount} available`
                : `${filteredOptions.length} of ${normalizedOptions.length} available`}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
