/** 内核更新进度的按钮文案：下载阶段带百分比，其余阶段只显示动作 */
export function getIpatoolCoreProgressLabel(t, progress) {
    switch (progress?.phase) {
        case 'downloading':
            return progress.percent != null
                ? t('ui.ipatoolCoreDownloading', { percent: progress.percent })
                : t('ui.ipatoolCoreUpdating');
        case 'verifying':
            return t('ui.ipatoolCoreVerifying');
        case 'installing':
            return t('ui.ipatoolCoreInstalling');
        default:
            return t('ui.ipatoolCoreUpdating');
    }
}
