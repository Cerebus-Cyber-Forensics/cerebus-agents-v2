import { useEffect, useState } from 'react';
import { BANK_NAME_AND_CODE_OPTIONS, FIELD_LIMITS } from '../types';

interface BankSelectInputProps {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
  onOtherValidityChange?: (missingOtherFields: boolean) => void;
}

function parseBankAndCode(raw: string): { bankName: string; branchCode: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { bankName: '', branchCode: '' };
  const match = trimmed.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
  if (match) {
    return {
      bankName: match[1].trim(),
      branchCode: match[2].trim(),
    };
  }
  return { bankName: trimmed, branchCode: '' };
}

export function BankSelectInput({
  value,
  onChange,
  disabled = false,
  required = true,
  onOtherValidityChange,
}: BankSelectInputProps) {
  const isPreset = (BANK_NAME_AND_CODE_OPTIONS as readonly string[]).includes(
    value,
  );
  const [otherSelected, setOtherSelected] = useState<boolean>(
    Boolean(value && !isPreset),
  );
  const [otherBankName, setOtherBankName] = useState<string>(() =>
    value && !isPreset ? parseBankAndCode(value).bankName : '',
  );
  const [otherBranchCode, setOtherBranchCode] = useState<string>(() =>
    value && !isPreset ? parseBankAndCode(value).branchCode : '',
  );

  useEffect(() => {
    if (!value) {
      return;
    }
    if ((BANK_NAME_AND_CODE_OPTIONS as readonly string[]).includes(value)) {
      setOtherSelected(false);
    } else {
      setOtherSelected(true);
      const parsed = parseBankAndCode(value);
      setOtherBankName(parsed.bankName);
      setOtherBranchCode(parsed.branchCode);
    }
  }, [value]);

  useEffect(() => {
    if (!onOtherValidityChange) return;
    if (!otherSelected) {
      onOtherValidityChange(false);
    } else {
      onOtherValidityChange(
        !otherBankName.trim() || !otherBranchCode.trim(),
      );
    }
  }, [otherSelected, otherBankName, otherBranchCode, onOtherValidityChange]);

  const handleSelectChange = (selected: string) => {
    if (selected === '__OTHER__') {
      setOtherSelected(true);
      setOtherBankName('');
      setOtherBranchCode('');
      onChange('');
      return;
    }
    setOtherSelected(false);
    setOtherBankName('');
    setOtherBranchCode('');
    onChange(selected);
  };

  const syncOtherValue = (nextName: string, nextCode: string) => {
    setOtherBankName(nextName);
    setOtherBranchCode(nextCode);
    const trimmedName = nextName.trim();
    const trimmedCode = nextCode.trim();
    if (trimmedName && trimmedCode) {
      onChange(`${trimmedName} (${trimmedCode})`.slice(0, FIELD_LIMITS.bankNameAndCode));
    } else if (trimmedName) {
      onChange(trimmedName.slice(0, FIELD_LIMITS.bankNameAndCode));
    } else {
      onChange('');
    }
  };

  const selectValue = otherSelected
    ? '__OTHER__'
    : (BANK_NAME_AND_CODE_OPTIONS as readonly string[]).includes(value)
      ? value
      : '';

  return (
    <div className="space-y-2.5">
      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">
          Bank name and code {required && <span className="text-red-600">*</span>}
        </label>
        <select
          required={required}
          disabled={disabled}
          value={selectValue}
          onChange={(e) => handleSelectChange(e.target.value)}
          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white disabled:bg-slate-50 disabled:text-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-600"
        >
          <option value="" disabled>
            Select bank name and branch code
          </option>
          {BANK_NAME_AND_CODE_OPTIONS.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
          <option value="__OTHER__">Other</option>
        </select>
      </div>

      {otherSelected && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-slate-50 border border-slate-200 rounded-lg">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Bank name {required && <span className="text-red-600">*</span>}
            </label>
            <input
              type="text"
              required={required}
              disabled={disabled}
              maxLength={80}
              value={otherBankName}
              onChange={(e) => syncOtherValue(e.target.value, otherBranchCode)}
              placeholder="Enter bank name"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white disabled:bg-slate-50 disabled:text-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Branch code {required && <span className="text-red-600">*</span>}
            </label>
            <input
              type="text"
              required={required}
              disabled={disabled}
              maxLength={24}
              value={otherBranchCode}
              onChange={(e) => syncOtherValue(otherBankName, e.target.value)}
              placeholder="e.g. 679000"
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg bg-white disabled:bg-slate-50 disabled:text-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>
      )}
    </div>
  );
}
