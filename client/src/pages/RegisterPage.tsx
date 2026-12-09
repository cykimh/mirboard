import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { errorText } from '@/api/errorText';
import { useAuthStore } from '@/features/auth/authStore';
import { markSignaturePromptPending } from '@/features/profile/signaturePromptMemory';
import { safeReturnPath } from '@/features/auth/returnPath';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';

export function RegisterPage() {
  const register = useAuthStore((s) => s.register);
  const login = useAuthStore((s) => s.login);
  const navigate = useNavigate();
  // D-133 — 로그인 화면이 넘긴 돌아갈 주소(초대받은 방 등). 규칙은 로그인 화면과 같다 — 사이트 안 경로만, 아니면 허브.
  const location = useLocation();
  const returnPath = safeReturnPath((location.state as { from?: unknown } | null)?.from);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await register(username, password);
      await login(username, password);
      // D-388 — 가입 직후 첫 메인에서 한 번 "시그니처 사운드 녹음하기" 창을 띄운다.
      const signedUp = useAuthStore.getState().user;
      if (signedUp) markSignaturePromptPending(signedUp.userId);
      navigate(returnPath ?? '/games', { replace: true });
    } catch (err) {
      const message = errorText(err, '회원가입 실패');
      setError(message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="app-shell flex min-h-screen items-center justify-center bg-background p-4 text-foreground">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-xl">회원가입</CardTitle>
          <CardDescription>
            이 사이트는 별명과 비밀번호만 저장합니다. 이메일/전화번호는
            받지 않습니다.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="reg-username">
                별명 (한글·영문·숫자 2~10자)
              </Label>
              <Input
                id="reg-username"
                type="text"
                value={username}
                // D-149 — 아이디 대신 별명. 서버 UsernamePolicy 와 같은 규칙.
                pattern="^[가-힣A-Za-z0-9]{2,10}$"
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="reg-password">비밀번호 (4자 이상)</Label>
              <Input
                id="reg-password"
                type="password"
                value={password}
                minLength={4}
                maxLength={64}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <Button type="submit" disabled={submitting}>
              {submitting ? '처리 중...' : '회원가입 후 로그인'}
            </Button>
          </form>
          <p className="mt-4 text-center text-sm text-muted-foreground">
            이미 계정이 있나요?{' '}
            <Link
              to="/login"
              state={returnPath ? { from: returnPath } : undefined}
              className="text-primary underline-offset-4 hover:underline"
            >
              로그인
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
