import React, { useCallback, useEffect, useState } from 'react';
import { Box, Button, Sheet, Stack, Typography } from '@mui/joy';
import { useTranslation } from 'react-i18next';
import Swal from 'sweetalert2';
import formatFileSize from '../utils/formatFileSize';
import {
    getDownloadCacheInfo,
    clearDownloadCache,
    isRateLimitError,
    resolveClientErrorMessage,
} from '../utils/api';

/**
 * 下载缓存管理：展示未完成下载产生的临时文件占用，并提供一键清理
 * 清理时服务端会先取消所有进行中的下载任务，再删除缓存
 */
export default function DownloadCacheManager() {
    const { t } = useTranslation();
    // { count, size, activeTaskCount }
    const [info, setInfo] = useState(null);
    const [clearing, setClearing] = useState(false);

    const loadInfo = useCallback(async () => {
        try {
            const response = await getDownloadCacheInfo();
            if (response.success && response.data) {
                setInfo(response.data);
                return response.data;
            }
        } catch (error) {
            console.warn('获取下载缓存失败:', error);
        }
        return null;
    }, []);

    useEffect(() => {
        loadInfo();
    }, [loadInfo]);

    const handleClear = async () => {
        // 打开确认框前刷新一次，保证提示里的进行中任务数是最新的
        const latestInfo = (await loadInfo()) || info;

        const result = await Swal.fire({
            icon: 'warning',
            title: t('ui.clearDownloadCacheConfirmTitle'),
            text: latestInfo?.activeTaskCount > 0
                ? t('ui.clearDownloadCacheConfirmWithTasks', { count: latestInfo.activeTaskCount })
                : t('ui.clearDownloadCacheConfirmText'),
            showCancelButton: true,
            confirmButtonText: t('ui.confirm'),
            cancelButtonText: t('ui.cancel'),
        });

        if (!result.isConfirmed) {
            return;
        }

        setClearing(true);
        try {
            const response = await clearDownloadCache();
            const { canceledTaskCount = 0, freedSize = 0 } = response.data || {};
            const size = formatFileSize(freedSize);

            Swal.fire({
                icon: 'success',
                title: canceledTaskCount > 0
                    ? t('ui.downloadCacheClearedWithTasks', { count: canceledTaskCount, size })
                    : t('ui.downloadCacheCleared', { size }),
                timer: 1800,
                toast: true,
                position: 'top',
                showConfirmButton: false,
            });
        } catch (error) {
            if (isRateLimitError(error)) {
                return;
            }

            Swal.fire({
                icon: 'error',
                title: t('ui.downloadCacheClearFailed'),
                text: resolveClientErrorMessage(error),
                confirmButtonText: t('ui.confirm'),
            });
        } finally {
            setClearing(false);
            loadInfo();
        }
    };

    let usageText = '—';
    if (info) {
        usageText = info.count > 0
            ? t('ui.downloadCacheUsage', { size: formatFileSize(info.size), count: info.count })
            : t('ui.downloadCacheEmpty');
    }

    return (
        <Sheet
            variant="outlined"
            sx={{ p: 2, borderRadius: 'md', boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)' }}
        >
            <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1.5}>
                <Box sx={{ minWidth: 0 }}>
                    <Typography level="title-md">{t('ui.downloadCache')}</Typography>
                    <Typography level="body-xs" sx={{ color: 'text.tertiary', mt: 0.5 }}>
                        {t('ui.downloadCacheHint')}
                    </Typography>
                    <Typography level="body-sm" sx={{ mt: 0.5 }}>{usageText}</Typography>
                </Box>
                <Button
                    size="sm"
                    variant="outlined"
                    color="danger"
                    loading={clearing}
                    onClick={handleClear}
                    sx={{ flexShrink: 0 }}
                >
                    {t('ui.clearDownloadCache')}
                </Button>
            </Stack>
        </Sheet>
    );
}
