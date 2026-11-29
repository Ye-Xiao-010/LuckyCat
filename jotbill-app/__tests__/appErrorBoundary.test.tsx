import React from 'react';
import { Text } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import * as Sentry from '@sentry/react-native';
import { AppErrorBoundary } from '../src/components/ui/AppErrorBoundary';

jest.mock('@sentry/react-native', () => ({
  captureException: jest.fn(),
}));

const captureExceptionMock = Sentry.captureException as unknown as jest.Mock;

type TestJson = ReactTestRenderer.ReactTestRendererJSON;

function collectText(node: TestJson | TestJson[] | string | null | undefined): string {
  if (node === null || node === undefined) {
    return '';
  }
  if (typeof node === 'string') {
    return node;
  }
  if (Array.isArray(node)) {
    return node.map(child => collectText(child)).join('');
  }
  return (node.children ?? []).map(child => collectText(child)).join('');
}

let consoleErrorSpy: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  // React 会把被边界捕获的渲染异常打印到 console.error，测试里静默掉。
  consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  consoleErrorSpy.mockRestore();
});

test('正常渲染时透传子节点', async () => {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(
      <AppErrorBoundary>
        <Text>正常内容</Text>
      </AppErrorBoundary>,
    );
  });

  expect(collectText(tree.toJSON())).toContain('正常内容');
  expect(captureExceptionMock).not.toHaveBeenCalled();
});

test('子组件渲染异常时展示降级界面、不向外冒泡并上报 Sentry', async () => {
  const Boom = () => {
    throw new Error('测试渲染崩溃');
  };

  let tree!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(
      <AppErrorBoundary>
        <Boom />
      </AppErrorBoundary>,
    );
  });

  const text = collectText(tree.toJSON());
  expect(text).toContain('页面出现了一点意外');
  expect(text).toContain('数据已保存在本地，不会丢失');
  // __DEV__ 下展示原始错误信息
  expect(text).toContain('测试渲染崩溃');

  expect(captureExceptionMock).toHaveBeenCalledTimes(1);
  const [capturedError, captureContext] = captureExceptionMock.mock.calls[0];
  expect(capturedError).toBeInstanceOf(Error);
  expect(capturedError.message).toBe('测试渲染崩溃');
  expect(captureContext.contexts.react).toHaveProperty('componentStack');
});

test('点击重新加载后恢复正常子组件渲染并触发 onReset', async () => {
  let shouldThrow = true;
  const Flaky = () => {
    if (shouldThrow) {
      throw new Error('首次渲染失败');
    }
    return <Text>恢复后的内容</Text>;
  };
  const onReset = jest.fn();

  let tree!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(
      <AppErrorBoundary onReset={onReset}>
        <Flaky />
      </AppErrorBoundary>,
    );
  });
  expect(collectText(tree.toJSON())).toContain('页面出现了一点意外');

  shouldThrow = false;
  const [reloadButton] = tree.root.findAll(
    node =>
      node.props.testID === 'app-error-boundary-reload' &&
      typeof node.props.onPress === 'function',
  );
  expect(reloadButton).toBeTruthy();

  await ReactTestRenderer.act(() => {
    reloadButton.props.onPress();
  });

  expect(onReset).toHaveBeenCalledTimes(1);
  expect(collectText(tree.toJSON())).toContain('恢复后的内容');
  expect(collectText(tree.toJSON())).not.toContain('页面出现了一点意外');
});
