"use client";

import { forwardRef, useEffect, useRef, useState, type InputHTMLAttributes, type TextareaHTMLAttributes } from "react";

// 日本語入力（変換中）を親の再描画で壊さない入力欄。
// 変換中は手元の値だけを更新し、確定したときに親へ渡す。親の値は入力中でないときだけ反映する。
function useImeValue(value: string, onValue: (v: string) => void) {
  const [local, setLocal] = useState(value);
  const composing = useRef(false);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current && !composing.current) setLocal(value);
  }, [value]);
  return {
    value: local,
    onChange: (e: { target: { value: string } }) => {
      setLocal(e.target.value);
      if (!composing.current) onValue(e.target.value);
    },
    onCompositionStart: () => {
      composing.current = true;
    },
    onCompositionEnd: (e: { currentTarget: { value: string } }) => {
      composing.current = false;
      setLocal(e.currentTarget.value);
      onValue(e.currentTarget.value);
    },
    onFocus: () => {
      focused.current = true;
    },
    onBlur: (e: { target: { value: string } }) => {
      focused.current = false;
      composing.current = false;
      if (e.target.value !== value) onValue(e.target.value);
    },
  };
}

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  value: string;
  onValue: (v: string) => void;
};
export const ImeInput = forwardRef<HTMLInputElement, InputProps>(function ImeInput({ value, onValue, ...rest }, ref) {
  const h = useImeValue(value, onValue);
  return <input ref={ref} {...rest} {...h} />;
});

type AreaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange"> & {
  value: string;
  onValue: (v: string) => void;
};
export const ImeTextarea = forwardRef<HTMLTextAreaElement, AreaProps>(function ImeTextarea({ value, onValue, ...rest }, ref) {
  const h = useImeValue(value, onValue);
  return <textarea ref={ref} {...rest} {...h} />;
});
