/**
 * Alert 上下文提供者
 * 提供命令式调用弹窗的能力
 *
 * 采用 FIFO 队列：同一时刻只展示一个弹窗，后续 alert()/confirm() 排队等待；
 * 关闭当前弹窗后自动弹出队首下一条，避免后到的调用覆盖正在展示的弹窗。
 */
import React, { createContext, useContext, useState, useCallback, useMemo, ReactNode } from 'react';
import { AlertModal, AlertButton } from '../components/modals/AlertModal';

interface AlertOptions {
  title?: string;
  message: string;
  buttons?: AlertButton[];
}

interface AlertQueueState {
  current: AlertOptions | null;
  queue: AlertOptions[];
}

interface AlertContextType {
  alert: (title: string, message?: string, buttons?: AlertButton[]) => void;
  confirm: (
    title: string,
    message: string,
    onConfirm: () => void,
    onCancel?: () => void,
    options?: { confirmText?: string; cancelText?: string; destructive?: boolean }
  ) => void;
}

const AlertContext = createContext<AlertContextType | undefined>(undefined);

const EMPTY_QUEUE_STATE: AlertQueueState = { current: null, queue: [] };

export const AlertProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [state, setState] = useState<AlertQueueState>(EMPTY_QUEUE_STATE);

  const enqueue = useCallback((options: AlertOptions) => {
    setState(prev =>
      prev.current === null
        ? { current: options, queue: prev.queue }
        : { current: prev.current, queue: [...prev.queue, options] },
    );
  }, []);

  const handleClose = useCallback(() => {
    setState(prev => {
      if (prev.queue.length === 0) {
        return prev.current === null ? prev : { current: null, queue: prev.queue };
      }
      const [next, ...rest] = prev.queue;
      return { current: next, queue: rest };
    });
  }, []);

  const alert = useCallback((title: string, message?: string, buttons?: AlertButton[]) => {
    // 如果只传了一个参数，当作 message 处理
    if (message === undefined && buttons === undefined) {
      enqueue({
        message: title,
        buttons: [{ text: '确定', style: 'default' }],
      });
    } else {
      enqueue({
        title,
        message: message || '',
        buttons: buttons || [{ text: '确定', style: 'default' }],
      });
    }
  }, [enqueue]);

  const confirm = useCallback((
    title: string,
    message: string,
    onConfirm: () => void,
    onCancel?: () => void,
    confirmOptions?: { confirmText?: string; cancelText?: string; destructive?: boolean }
  ) => {
    const { confirmText = '确定', cancelText = '取消', destructive = false } = confirmOptions || {};

    enqueue({
      title,
      message,
      buttons: [
        {
          text: cancelText,
          style: 'cancel',
          onPress: onCancel,
        },
        {
          text: confirmText,
          style: destructive ? 'destructive' : 'default',
          onPress: onConfirm,
        },
      ],
    });
  }, [enqueue]);

  const value = useMemo(() => ({ alert, confirm }), [alert, confirm]);

  return (
    <AlertContext.Provider value={value}>
      {children}
      <AlertModal
        visible={state.current !== null}
        title={state.current?.title}
        message={state.current?.message ?? ''}
        buttons={state.current?.buttons}
        onClose={handleClose}
      />
    </AlertContext.Provider>
  );
};

export const useAlert = (): AlertContextType => {
  const context = useContext(AlertContext);
  if (!context) {
    throw new Error('useAlert must be used within an AlertProvider');
  }
  return context;
};
