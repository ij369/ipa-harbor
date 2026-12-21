import React from 'react';
import { Chip } from '@mui/joy';
import { useTranslation } from 'react-i18next';

const compactChipSx = {
    flexShrink: 0,
    fontSize: '11px',
    '--Chip-minHeight': '18px',
    '--Chip-paddingInline': '6px',
};

const commitChipSx = { ...compactChipSx, fontFamily: 'code' };

/** commit id 标签：点击跳转到对应的 GitHub commit 页，没有 commit 时不渲染 */
export function CommitChip({ shortCommit, commitUrl }) {
    if (!shortCommit) {
        return null;
    }

    return (
        <Chip
            size="sm"
            variant="outlined"
            color="neutral"
            slotProps={{
                action: {
                    component: 'a',
                    href: commitUrl,
                    target: '_blank',
                    rel: 'noopener noreferrer',
                },
            }}
            sx={commitChipSx}
        >
            {shortCommit}
        </Chip>
    );
}

/** 版本号为 -dev（由源码编译）时的“源码构建”标记 */
export function SourceBuildChip() {
    const { t } = useTranslation();

    return (
        <Chip size="sm" variant="soft" color="neutral" sx={compactChipSx}>
            {t('ui.sourceBuild')}
        </Chip>
    );
}
