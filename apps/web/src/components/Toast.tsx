import { useEffect } from 'react';
import { CheckCircle2, FolderOpen, X } from 'lucide-react';
import { useI18n } from '../i18n';
import { desktop, type SaveResult } from '../export/save';

export function SavedToast({ result, onClose }: { result: SaveResult; onClose: () => void }) {
  const { t } = useI18n();
  useEffect(() => {
    const timer = setTimeout(onClose, 7000);
    return () => clearTimeout(timer);
  }, [result, onClose]);
  return (
    <div className="toast" role="status" aria-live="polite">
      <span className="toast-icon"><CheckCircle2 size={20} /></span>
      <div className="toast-text">
        <b>{t('export.saved')}</b>
        <span className="mono" title={result.path ?? result.file}>{result.file}</span>
      </div>
      {result.path && desktop && (
        <button className="btn toast-action" onClick={() => void desktop?.showInFolder(result.path!)}>
          <FolderOpen size={14} /> {t('export.show')}
        </button>
      )}
      <button className="icon-btn toast-close" onClick={onClose} aria-label={t('dm.close')}>
        <X size={15} />
      </button>
      <span className="toast-timer" />
    </div>
  );
}
