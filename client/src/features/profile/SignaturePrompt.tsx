import { useState } from 'react';
import { useAuthStore } from '@/features/auth/authStore';
import { SignatureRecorder } from './SignatureRecorder';
import { isSignaturePromptPending, markSignaturePromptDone } from './signaturePromptMemory';

/**
 * D-388 — 가입 직후 첫 메인에서 한 번 "시그니처 사운드 녹음하기" 창을 띄운다(가입 화면이 `pending` 을 적는다). 닫거나 저장하면 이 브라우저·
 * 이 계정으로는 다시 뜨지 않는다. 게스트는 녹음할 수 없어 뜨지 않는다.
 */
export function SignaturePrompt() {
  const token = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const [open, setOpen] = useState(() => !!user && !user.guest && isSignaturePromptPending(user.userId));
  if (!token || !user || user.guest) return null;
  return (
    <SignatureRecorder
      open={open}
      firstTime
      token={token}
      userId={user.userId}
      onClose={() => {
        markSignaturePromptDone(user.userId);
        setOpen(false);
      }}
    />
  );
}
