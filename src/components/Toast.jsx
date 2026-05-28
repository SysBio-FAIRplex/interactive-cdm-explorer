import { useState, useEffect, useCallback } from 'react';

const COLORS = {
  success: 'bg-green-800 text-green-100 border-green-600',
  warning: 'bg-amber-800 text-amber-100 border-amber-600',
  info: 'bg-gray-800 text-gray-100 border-gray-600',
};

function ToastItem({ message, type = 'info', duration = 4000, onDone }) {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => {
      setVisible(false);
      setTimeout(() => onDone?.(), 300);
    }, duration);
    return () => clearTimeout(timer);
  }, [duration, onDone]);

  return (
    <div
      className={`px-4 py-2 rounded border shadow-lg text-sm transition-opacity duration-300 ${
        visible ? 'opacity-100' : 'opacity-0'
      } ${COLORS[type] || COLORS.info}`}
    >
      {message}
    </div>
  );
}

export function useToast() {
  const [toasts, setToasts] = useState([]);

  const addToast = useCallback((message, type = 'info') => {
    const id = Date.now();
    setToasts((prev) => [...prev, { id, message, type }]);
  }, []);

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const ToastContainer = useCallback(() => {
    if (toasts.length === 0) return null;
    return (
      <div className="fixed top-16 right-4 z-50 flex flex-col gap-2">
        {toasts.map((t) => (
          <ToastItem
            key={t.id}
            message={t.message}
            type={t.type}
            onDone={() => removeToast(t.id)}
          />
        ))}
      </div>
    );
  }, [toasts, removeToast]);

  return { addToast, ToastContainer };
}
