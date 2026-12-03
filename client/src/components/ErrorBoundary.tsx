import { Component, Fragment, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  /** 받은 오류를 무엇으로 콘솔에 남길지(앞머리). */
  label: string;
  /** 대체 화면. `retry` 는 안쪽을 새로 붙인다(`key` 를 올린다 — 안쪽 훅의 reset·구독이 처음부터 다시 돈다). */
  fallback: (retry: () => void) => ReactNode;
  /** 다시 붙이기 직전에 부른다(지연 로딩 조각을 새로 받게 하는 등). */
  onRetry?: () => void;
}

interface State {
  error: unknown;
  attempt: number;
}

/**
 * D-360 — 잡지 못한 렌더 오류는 React 18 이 루트 전체를 내린다(흰 화면). 이 경계가 아래 트리의 렌더 오류를 받아 대체 화면을 그린다.
 * 이벤트 처리기·비동기 오류는 경계가 받지 않는다(React 규칙) — 그쪽은 각자 잡는다. 화면 문구는 쓰는 쪽(`BoardErrorBoundary`·
 * `AppErrorBoundary`)이 정한다.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, attempt: 0 };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    // `null` 을 던지는 코드도 있다 — 받은 것 자체가 아니라 "받았다"를 기억한다.
    return { error: error ?? new Error('알 수 없는 렌더 오류') };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(this.props.label, error, info.componentStack ?? '');
  }

  private readonly retry = () => {
    this.props.onRetry?.();
    this.setState((s) => ({ error: null, attempt: s.attempt + 1 }));
  };

  render(): ReactNode {
    if (this.state.error) return this.props.fallback(this.retry);
    return <Fragment key={this.state.attempt}>{this.props.children}</Fragment>;
  }
}
