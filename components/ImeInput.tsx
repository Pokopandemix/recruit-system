"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ChangeEvent,
  type CompositionEvent,
  type FocusEvent,
  type ForwardedRef,
  type InputHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";

// 日本語入力（変換）を壊さない入力欄。
// 打っている間は、アプリから入力欄に一切さわらない（iPhoneは入力欄が書き換わると変換候補が消えて漢字にできなくなるため）。
// 変換中は親へ渡さず、確定したとき・入力欄を離れたときに渡す。親の値は、入力中でなければ入力欄へ反映する。
function useIme<T extends HTMLInputElement | HTMLTextAreaElement>(
  value: string,
  onValue: (v: string) => void,
  fwd: ForwardedRef<T>,
  user: { onBlur?: (e: FocusEvent<T>) => void; onCompositionStart?: (e: CompositionEvent<T>) => void; onCompositionEnd?: (e: CompositionEvent<T>) => void }
) {
  const el = useRef<T>(null);
  useImperativeHandle(fwd, () => el.current as T);
  const [initial] = useState(value); // 最初の値だけ渡す（以降Reactは入力欄を書き換えない）
  const composing = useRef(false);
  const last = useRef(value); // 最後に親とやり取りした値
  const cb = useRef(onValue);
  cb.current = onValue;

  // 親の値が（自分の入力以外で）変わったら入力欄へ反映。入力中（カーソルがある間）は触らない
  useEffect(() => {
    const n = el.current;
    if (!n || composing.current || value === last.current || document.activeElement === n) return;
    last.current = value;
    if (n.value !== value) n.value = value;
  }, [value]);

  const emit = (v: string) => {
    if (v === last.current) return;
    last.current = v;
    cb.current(v);
  };
  return {
    ref: el,
    defaultValue: initial,
    onChange: (e: ChangeEvent<T>) => {
      if (!composing.current && !(e.nativeEvent as InputEvent).isComposing) emit(e.currentTarget.value);
    },
    onCompositionStart: (e: CompositionEvent<T>) => {
      composing.current = true;
      user.onCompositionStart?.(e);
    },
    onCompositionEnd: (e: CompositionEvent<T>) => {
      composing.current = false;
      emit(e.currentTarget.value);
      user.onCompositionEnd?.(e);
    },
    onBlur: (e: FocusEvent<T>) => {
      composing.current = false;
      emit(e.currentTarget.value);
      user.onBlur?.(e);
    },
  };
}

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "defaultValue" | "onChange"> & {
  value: string;
  onValue: (v: string) => void;
};
export const ImeInput = forwardRef<HTMLInputElement, InputProps>(function ImeInput({ value, onValue, ...rest }, ref) {
  const h = useIme<HTMLInputElement>(value, onValue, ref, rest);
  return <input {...rest} {...h} />;
});

type AreaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "defaultValue" | "onChange"> & {
  value: string;
  onValue: (v: string) => void;
};
export const ImeTextarea = forwardRef<HTMLTextAreaElement, AreaProps>(function ImeTextarea({ value, onValue, ...rest }, ref) {
  const h = useIme<HTMLTextAreaElement>(value, onValue, ref, rest);
  return <textarea {...rest} {...h} />;
});
