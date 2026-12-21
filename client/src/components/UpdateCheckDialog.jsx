import React, { useCallback, useEffect, useState } from 'react';
import {
    Box,
    Button,
    Chip,
    CircularProgress,
    IconButton,
    LinearProgress,
    Link,
    Sheet,
    Stack,
    Tooltip,
    Typography,
} from '@mui/joy';
import { ExpandMore, Refresh, Restore, SystemUpdateAlt } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import dayjs from 'dayjs';
import Dialog from './Dialog';
import { CommitChip, SourceBuildChip } from './CoreBadges';
import { checkAppUpdate, isRateLimitError, resolveClientErrorMessage } from '../utils/api';
import { resolveApiErrorDetail } from '../utils/resolveApiMessage';
import formatFileSize from '../utils/formatFileSize';
import { getIpatoolCoreProgressLabel } from '../utils/ipatoolCoreProgress';

const HARBOR_COMMITS_URL = 'https://github.com/ij369/ipa-harbor/commits/main/';
const IPATOOL_COMMITS_URL = 'https://github.com/majd/ipatool/commits/main/';
const DOCKER_HUB_TAGS_URL = 'https://hub.docker.com/r/uuphy/ipa-harbor/tags';

/** 日期分组圆圈颜色：当前使用 / 镜像内置 / 其他 */
const DATE_TONE_COLORS = { current: 'primary.500', bundled: 'warning.500', default: 'neutral.400' };
/** 时间线节点圆点尺寸（px） */
const DOT_SIZES = { current: 10, small: 6, hidden: 4 };

/** 标题列宽度 CSS 变量：区块标题与各版本行标题共用，使仓库链接与版本值左对齐 */
const LABEL_WIDTH_VAR = '--version-label-width';

/** 超过该节点数时时间线改为固定高度内滚动 */
const TIMELINE_SCROLL_THRESHOLD = 6;

/** 新窗口打开的外链 */
function ExternalLink({ href, children, ...props }) {
    return (
        <Link href={href} target="_blank" rel="noopener noreferrer" {...props}>
            {children}
        </Link>
    );
}

/** 融入周围文字样式的外链（继承字号，悬停显示下划线） */
function InlineLink({ href, children }) {
    return (
        <ExternalLink href={href} level="inherit" color="neutral" underline="hover">
            {children}
        </ExternalLink>
    );
}

function VersionLine({ label, version, sourceBuild, shortCommit, commitUrl, note }) {
    return (
        <Stack direction="row" alignItems="center" flexWrap="wrap" columnGap={0.75} sx={{ minHeight: 22 }}>
            <Typography level="body-xs" sx={{ color: 'text.tertiary', width: `var(${LABEL_WIDTH_VAR})`, flexShrink: 0 }}>
                {label}
            </Typography>
            <Typography level="body-sm">{version ? `v${version}` : '—'}</Typography>
            {sourceBuild ? <SourceBuildChip /> : null}
            <CommitChip shortCommit={shortCommit} commitUrl={commitUrl} />
            {note ? (
                <Typography level="body-xs" sx={{ color: 'text.tertiary' }}>{note}</Typography>
            ) : null}
        </Stack>
    );
}

/**
 * 时间线单行：左侧圆点 + 连接线，右侧内容
 * @param {'current' | 'date' | 'small' | 'hidden'} dot - date 为日期分组节点（小圆圈），small 为分组内的提交
 * @param {'current' | 'bundled' | 'default'} [dateTone] - 仅 date 节点使用的颜色
 */
function TimelineRow({ dot, dateTone, isLast, children }) {
    const paddingTop = { date: '5px', current: '5px', small: '7px', hidden: '8px' }[dot];

    let marker;
    if (dot === 'date') {
        // 日期分组：小圆圈，当前使用与镜像内置所在日期用不同颜色区分
        marker = (
            <Box
                sx={{
                    width: 10,
                    height: 10,
                    borderRadius: '50%',
                    flexShrink: 0,
                    border: '2px solid',
                    borderColor: DATE_TONE_COLORS[dateTone] || DATE_TONE_COLORS.default,
                    bgcolor: 'background.surface',
                }}
            />
        );
    } else {
        const size = DOT_SIZES[dot];
        marker = (
            <Box
                sx={{
                    width: size,
                    height: size,
                    borderRadius: '50%',
                    flexShrink: 0,
                    ...(dot === 'current'
                        ? { bgcolor: 'primary.500', border: '2px solid', borderColor: 'primary.500' }
                        : { bgcolor: 'neutral.400' }),
                }}
            />
        );
    }

    return (
        <Stack direction="row" gap={1}>
            <Stack alignItems="center" sx={{ width: 18, flexShrink: 0, pt: paddingTop }}>
                {marker}
                {!isLast && <Box sx={{ flex: 1, width: 2, mt: 0.25, bgcolor: 'neutral.300' }} />}
            </Stack>
            {children}
        </Stack>
    );
}

/** 按日期把（新 → 旧）的节点分组；没有日期的节点并入上一组 */
function groupItemsByDate(items) {
    const groups = [];
    items.forEach((item) => {
        const key = item.date ? dayjs(item.date).format('YYYY-MM-DD') : null;
        const last = groups[groups.length - 1];
        if (last && (key === null || last.key === key)) {
            last.items.push(item);
        } else {
            groups.push({ key: key || `nodate-${item.key}`, items: [item] });
        }
    });
    return groups;
}

/** 分组圆圈颜色：含当前使用版本优先，其次含镜像内置版本 */
function getGroupTone(group) {
    if (group.items.some((item) => item.current)) {
        return 'current';
    }
    return group.items.some((item) => item.bundled) ? 'bundled' : 'default';
}

/**
 * 通用时间线：按日期分组，最新在上、最旧（当前/内置）在下
 * 最新与最旧两组默认展开，中间日期默认折叠；含关键节点（当前版本/最新发布/内置）的分组始终展开且不可折叠
 * item: { key, date, pinned, current, bundled, shortCommit, commitUrl, badges: [{ text, color }], text, action }
 */
function Timeline({ items, hiddenLabel }) {
    const { t } = useTranslation();
    // 用户手动展开/折叠的分组，优先于默认规则
    const [overrides, setOverrides] = useState({});

    const groups = groupItemsByDate(items);
    const isLocked = (group) => group.items.some((item) => item.pinned);
    const isExpanded = (group, index) => isLocked(group)
        || (overrides[group.key] ?? (index === 0 || index === groups.length - 1));
    const toggleGroup = (group, index) => {
        setOverrides((prev) => ({ ...prev, [group.key]: !isExpanded(group, index) }));
    };

    const rows = [];
    groups.forEach((group, index) => {
        const expanded = isExpanded(group, index);
        if (hiddenLabel && index === groups.length - 1) {
            rows.push({ type: 'hidden', key: 'hidden' });
        }
        if (!group.key.startsWith('nodate-')) {
            rows.push({
                type: 'header',
                key: `group-${group.key}`,
                group,
                index,
                expanded,
                locked: isLocked(group),
                tone: getGroupTone(group),
            });
        }
        if (expanded) {
            group.items.forEach((item) => rows.push({ type: 'item', key: item.key, item }));
        }
    });

    const scrollable = rows.length > TIMELINE_SCROLL_THRESHOLD;

    return (
        <Box
            sx={{
                mt: 0.5,
                ...(scrollable && {
                    maxHeight: 320,
                    overflowY: 'auto',
                    overscrollBehavior: 'contain',
                    pr: 0.5,
                }),
            }}
        >
            {rows.map((row, rowIndex) => {
                const isLast = rowIndex === rows.length - 1;

                if (row.type === 'hidden') {
                    return (
                        <TimelineRow key={row.key} dot="hidden" isLast={false}>
                            <Typography level="body-xs" sx={{ color: 'text.tertiary', py: 0.25, wordBreak: 'break-all' }}>
                                {hiddenLabel}
                            </Typography>
                        </TimelineRow>
                    );
                }

                if (row.type === 'header') {
                    const commitCount = row.group.items.filter((item) => item.shortCommit).length;
                    const toggle = () => toggleGroup(row.group, row.index);
                    return (
                        <TimelineRow key={row.key} dot="date" dateTone={row.tone} isLast={isLast}>
                            <Stack
                                direction="row"
                                alignItems="center"
                                gap={0.5}
                                {...(row.locked
                                    ? {}
                                    : {
                                        role: 'button',
                                        tabIndex: 0,
                                        'aria-expanded': row.expanded,
                                        onClick: toggle,
                                        onKeyDown: (event) => {
                                            if (event.key === 'Enter' || event.key === ' ') {
                                                event.preventDefault();
                                                toggle();
                                            }
                                        },
                                    })}
                                sx={{
                                    cursor: row.locked ? 'default' : 'pointer',
                                    userSelect: 'none',
                                    pb: 0.75,
                                    minHeight: 20,
                                }}
                            >
                                {/* 禁止折叠的分组仍显示箭头，但降低透明度 */}
                                <ExpandMore
                                    sx={{
                                        fontSize: 16,
                                        color: 'text.tertiary',
                                        opacity: row.locked ? 0.35 : 1,
                                        transform: row.expanded ? 'none' : 'rotate(-90deg)',
                                        transition: 'transform 0.2s ease',
                                    }}
                                />
                                <Typography level="body-xs" sx={{ fontWeight: 'md' }}>
                                    {row.group.key}
                                </Typography>
                                {commitCount > 0 && (
                                    <Typography level="body-xs" sx={{ color: 'text.tertiary' }}>
                                        {t('ui.timelineCommitCount', { count: commitCount })}
                                    </Typography>
                                )}
                            </Stack>
                        </TimelineRow>
                    );
                }

                const { item } = row;
                return (
                    <TimelineRow key={row.key} dot={item.current ? 'current' : 'small'} isLast={isLast}>
                        <Stack gap={0.25} sx={{ minWidth: 0, flex: 1, pb: isLast ? 0 : 1.25 }}>
                            <Stack direction="row" alignItems="center" flexWrap="wrap" columnGap={0.75} rowGap={0.25}>
                                <CommitChip shortCommit={item.shortCommit} commitUrl={item.commitUrl} />
                                {item.badges.map((badge) => (
                                    <Chip key={badge.text} size="sm" variant="soft" color={badge.color}>
                                        {badge.text}
                                    </Chip>
                                ))}
                            </Stack>
                            {item.text ? (
                                <Typography level="body-xs" sx={{ color: 'text.tertiary', wordBreak: 'break-word' }}>
                                    {item.text}
                                </Typography>
                            ) : null}
                            {item.action ? <Box sx={{ mt: 0.5 }}>{item.action}</Box> : null}
                        </Stack>
                    </TimelineRow>
                );
            })}
        </Box>
    );
}

/** 检测状态标签：检测中 / 最新 / 有更新 / 失败 */
function StatusBadge({ loading, error, updateAvailable }) {
    const { t } = useTranslation();

    if (loading) {
        return <CircularProgress size="sm" sx={{ '--CircularProgress-size': '18px' }} />;
    }
    if (error) {
        return <Chip size="sm" color="neutral" variant="soft">{t('ui.updateCheckFailed')}</Chip>;
    }
    return updateAvailable
        ? <Chip size="sm" color="primary" variant="soft">{t('ui.updateAvailableShort')}</Chip>
        : <Chip size="sm" color="success" variant="soft">{t('ui.ipatoolCoreLatest')}</Chip>;
}

/** 估算文字宽度（px）：中日韩字符按 1em，其余按 0.52em */
function estimateTextWidth(text, fontSize) {
    const em = Array.from(String(text)).reduce(
        (sum, char) => sum + (/[\u2e80-\u9fff\uac00-\ud7af]/.test(char) ? 1 : 0.52),
        0
    );
    return em * fontSize;
}

function SectionHeader({ title, repoName, repoUrl, badge }) {
    return (
        <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
            <Stack direction="row" alignItems="baseline" flexWrap="wrap" columnGap={0.75} sx={{ minWidth: 0 }}>
                <Typography level="title-sm" sx={{ width: `var(${LABEL_WIDTH_VAR})`, flexShrink: 0 }}>
                    {title}
                </Typography>
                <ExternalLink href={repoUrl} level="body-xs" color="neutral" underline="hover" noWrap>
                    {repoName}
                </ExternalLink>
            </Stack>
            {badge}
        </Stack>
    );
}

/**
 * 内核时间线：服务端已按「最新在上、镜像内置在最下」排好
 */
function buildCoreItems(t, core, { busy, action, progress, onUpdate, onRestore }) {
    return core.timeline.items.map((item) => {
        const badges = [];
        if (item.isLatestRelease) {
            badges.push({ text: t('ui.timelineLatestRelease', { version: item.tag?.replace(/^v/i, '') }), color: 'success' });
        }
        if (item.isBundled) {
            badges.push({ text: t('ui.timelineBundled'), color: 'neutral' });
        }
        if (item.isCurrent) {
            badges.push({ text: t('ui.timelineInUse'), color: 'primary' });
        }

        let actionNode = null;
        if (core.updateAvailable && item.isLatestRelease && !item.isCurrent) {
            const updating = action === 'update';
            const determinate = updating && progress?.phase === 'downloading' && progress.percent != null;
            actionNode = (
                <Stack gap={0.75}>
                    <Button
                        fullWidth
                        variant="soft"
                        color="primary"
                        size="sm"
                        loading={updating}
                        loadingPosition="start"
                        disabled={busy}
                        onClick={onUpdate}
                        startDecorator={<SystemUpdateAlt />}
                    >
                        {updating ? getIpatoolCoreProgressLabel(t, progress) : t('ui.updateToThisVersion')}
                    </Button>
                    {updating && (
                        <Stack gap={0.25} sx={{ width: '100%' }}>
                            <LinearProgress
                                size="sm"
                                determinate={determinate}
                                value={determinate ? progress.percent : 25}
                            />
                            {determinate && progress.total ? (
                                <Typography level="body-xs" sx={{ color: 'text.tertiary' }}>
                                    {formatFileSize(progress.received)} / {formatFileSize(progress.total)}
                                </Typography>
                            ) : null}
                        </Stack>
                    )}
                </Stack>
            );
        } else if (core.canRestore && item.isBundled && !item.isCurrent) {
            actionNode = (
                <Button
                    variant="outlined"
                    color="neutral"
                    size="sm"
                    loading={action === 'restore'}
                    loadingPosition="start"
                    disabled={busy}
                    onClick={onRestore}
                    startDecorator={<Restore />}
                >
                    {t('ui.restoreToThisVersion')}
                </Button>
            );
        }

        return {
            key: item.commit,
            date: item.date,
            pinned: item.isLatestRelease || item.isBundled || item.isCurrent,
            current: item.isCurrent,
            bundled: item.isBundled,
            shortCommit: item.shortCommit,
            commitUrl: item.commitUrl,
            badges,
            text: item.message || '',
            action: actionNode,
        };
    });
}

/**
 * 镜像时间线：当前镜像发布 → 现在，期间的 GitHub 提交与最新镜像按时间排列
 */
function buildHarborItems(t, data) {
    const dockerHubUrl = data.dockerHubUrl || DOCKER_HUB_TAGS_URL;
    const formatPublished = (date) => {
        const days = dayjs().diff(date, 'day');
        const ago = days < 1 ? t('ui.today') : t('ui.daysAgo', { count: days });
        return (
            <InlineLink href={dockerHubUrl}>
                {`${t('ui.imagePublishedAt', { date: dayjs(date).format('YYYY-MM-DD HH:mm') })} · ${ago}`}
            </InlineLink>
        );
    };

    const entries = (data.commits?.commits || []).map((commit) => ({
        sortTime: commit.date ? dayjs(commit.date).valueOf() : 0,
        item: {
            key: commit.commit,
            date: commit.date,
            pinned: false,
            current: false,
            shortCommit: commit.shortCommit,
            commitUrl: commit.commitUrl,
            badges: [],
            text: commit.message || '',
            action: null,
        },
    }));

    entries.push({
        // 缺少发布时间时放到最上面
        sortTime: data.latestPublishedAt ? dayjs(data.latestPublishedAt).valueOf() : Number.MAX_SAFE_INTEGER,
        item: {
            key: `image-${data.latestVersion}`,
            date: data.latestPublishedAt,
            pinned: true,
            current: false,
            shortCommit: null,
            badges: [{ text: t('ui.timelineLatestImage', { version: data.latestVersion }), color: 'success' }],
            text: data.latestPublishedAt ? formatPublished(data.latestPublishedAt) : '',
            action: data.latestPublishedAt ? null : (
                <ExternalLink href={dockerHubUrl} level="body-sm">
                    {t('ui.viewDockerTags')}
                </ExternalLink>
            ),
        },
    });

    const items = entries.sort((a, b) => b.sortTime - a.sortTime).map((entry) => entry.item);

    items.push({
        key: `image-${data.currentVersion}`,
        date: data.currentPublishedAt,
        pinned: true,
        current: true,
        shortCommit: null,
        badges: [
            { text: `v${data.currentVersion}`, color: 'neutral' },
            { text: t('ui.timelineInUse'), color: 'primary' },
        ],
        text: formatPublished(data.currentPublishedAt),
        action: null,
    });

    return items;
}

/**
 * 检测更新弹窗：分别检测镜像（ipa-harbor）与内核（majd/ipatool）
 * 内核状态与更新操作由父组件持有，设置页内联的内核版本行共用同一份数据
 */
export default function UpdateCheckDialog({
    isOpen,
    onClose,
    onHarborVersion,
    ipatoolCore,
    onRefreshCore,
    onUpdateCore,
    onRestoreCore,
    coreAction,
    coreProgress,
}) {
    const { t } = useTranslation();
    const [harbor, setHarbor] = useState({ loading: false, data: null, error: null });
    const [coreLoading, setCoreLoading] = useState(false);

    const runCheck = useCallback(async () => {
        setHarbor((prev) => ({ ...prev, loading: true, error: null }));
        setCoreLoading(true);

        const harborTask = checkAppUpdate(true)
            .then((response) => {
                const data = response.data;
                if (data?.currentVersion) {
                    onHarborVersion?.(data.currentVersion);
                }
                setHarbor({ loading: false, data, error: null });
            })
            .catch((error) => {
                if (!isRateLimitError(error)) {
                    console.warn('检查镜像版本失败:', error);
                }
                setHarbor({
                    loading: false,
                    data: null,
                    error: isRateLimitError(error) ? '' : resolveClientErrorMessage(error),
                });
            });

        const coreTask = Promise.resolve(onRefreshCore(true, true)).finally(() => setCoreLoading(false));

        await Promise.all([harborTask, coreTask]);
    }, [onHarborVersion, onRefreshCore]);

    useEffect(() => {
        if (isOpen) {
            runCheck();
        }
        // 仅在打开时触发检测
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen]);

    const harborData = harbor.data;
    const harborUpdateAvailable = Boolean(harborData && !harborData.isLatest);
    const harborHasTimeline = harborUpdateAvailable && Boolean(harborData.currentPublishedAt && harborData.commits);
    const core = ipatoolCore;
    const coreError = core?.checkError
        ? resolveApiErrorDetail({ errorCode: core.checkError })
        : null;
    const checking = harbor.loading || coreLoading;
    const coreBusy = Boolean(coreAction);

    // 区块标题（title-sm 14px）与版本行标题（body-xs 12px）取同一列宽，标题、仓库链接与版本值整体对齐
    const labelColumnWidth = Math.ceil(Math.max(
        ...[t('ui.imageVersion'), t('ui.coreVersion')].map((text) => estimateTextWidth(text, 14)),
        ...[t('ui.timelineInUse'), t('ui.currentVersion'), t('ui.latestVersion'), t('ui.bundledCore')]
            .map((text) => estimateTextWidth(text, 12))
    )) + 4;

    const dockerHubUrl = harborData?.dockerHubUrl || DOCKER_HUB_TAGS_URL;
    const currentPublishedNote = harborData?.currentPublishedAt
        ? dayjs(harborData.currentPublishedAt).format('YYYY-MM-DD')
        : null;

    // 内核时间线中间提示：有被折叠的提交时显示数量，历史获取失败（降级）时引导到 GitHub 查看
    let coreHiddenLabel = null;
    if (core?.timeline?.hiddenCount > 0) {
        coreHiddenLabel = t('ui.timelineHiddenCommits', { count: core.timeline.hiddenCount });
    } else if (core?.timeline?.partial) {
        coreHiddenLabel = (
            <>
                {t('ui.timelineSeeMoreCommits')}
                {' '}
                <InlineLink href={IPATOOL_COMMITS_URL}>{IPATOOL_COMMITS_URL}</InlineLink>
            </>
        );
    }

    // 镜像内置的内核版本，属于镜像信息，展示在镜像版本区块内
    // 暂时隐藏（display: none），后续再决定如何渲染
    const bundledCoreLine = (
        <Box sx={{ display: 'none' }}>
            <VersionLine
                label={t('ui.bundledCore')}
                version={core?.bundled?.displayVersion}
                sourceBuild={core?.bundled?.sourceBuild}
                shortCommit={core?.bundled?.shortCommit}
                commitUrl={core?.bundled?.commitUrl}
            />
        </Box>
    );

    return (
        <Dialog
            isOpen={isOpen}
            onClose={onClose}
            title={t('ui.checkForUpdates')}
            size="medium"
            headerActions={(
                <Tooltip title={t('ui.recheck')} variant="outlined" placement="bottom" arrow>
                    <IconButton
                        variant="plain"
                        color="neutral"
                        size="sm"
                        loading={checking}
                        disabled={checking || coreBusy}
                        onClick={runCheck}
                        aria-label={t('ui.recheck')}
                    >
                        <Refresh />
                    </IconButton>
                </Tooltip>
            )}
        >
            <Stack gap={1.5} sx={{ py: 0.5, [LABEL_WIDTH_VAR]: `${labelColumnWidth}px` }}>
                <Sheet variant="outlined" sx={{ p: 1.5, borderRadius: 'md' }}>
                    <Stack gap={0.75}>
                        <SectionHeader
                            title={t('ui.imageVersion')}
                            repoName="ij369/ipa-harbor"
                            repoUrl={HARBOR_COMMITS_URL}
                            badge={(
                                <StatusBadge
                                    loading={harbor.loading}
                                    error={harbor.error}
                                    updateAvailable={harborUpdateAvailable}
                                />
                            )}
                        />
                        {harborHasTimeline ? (
                            <>
                                {/* 历史顶部：当前使用的镜像版本 */}
                                <VersionLine label={t('ui.timelineInUse')} version={harborData?.currentVersion} />
                                {bundledCoreLine}
                                <Timeline
                                    items={buildHarborItems(t, harborData)}
                                    hiddenLabel={harborData.commits.truncated ? t('ui.timelineMoreCommits') : null}
                                />
                            </>
                        ) : (
                            <>
                                <VersionLine
                                    label={t('ui.currentVersion')}
                                    version={harborData?.currentVersion}
                                    note={currentPublishedNote ? (
                                        <InlineLink href={dockerHubUrl}>
                                            {t('ui.imagePublishedAt', { date: currentPublishedNote })}
                                        </InlineLink>
                                    ) : null}
                                />
                                {bundledCoreLine}
                                {harborUpdateAvailable && (
                                    <>
                                        <VersionLine
                                            label={t('ui.latestVersion')}
                                            version={harborData.latestVersion}
                                        />
                                        <ExternalLink href={dockerHubUrl} level="body-sm">
                                            {t('ui.viewDockerTags')}
                                        </ExternalLink>
                                    </>
                                )}
                            </>
                        )}
                        {harbor.error ? (
                            <Typography level="body-xs" color="danger">{harbor.error}</Typography>
                        ) : null}
                    </Stack>
                </Sheet>

                <Sheet variant="outlined" sx={{ p: 1.5, borderRadius: 'md' }}>
                    <Stack gap={0.75}>
                        <SectionHeader
                            title={t('ui.coreVersion')}
                            repoName="majd/ipatool"
                            repoUrl={IPATOOL_COMMITS_URL}
                            badge={(
                                <StatusBadge
                                    loading={coreLoading}
                                    error={coreError}
                                    updateAvailable={Boolean(core?.updateAvailable)}
                                />
                            )}
                        />
                        {/* 顶部：使用中版本（无历史时 commit chip 自动隐藏） */}
                        <VersionLine
                            label={t('ui.timelineInUse')}
                            version={core?.current?.displayVersion}
                            sourceBuild={core?.current?.sourceBuild}
                            shortCommit={core?.current?.shortCommit}
                            commitUrl={core?.current?.commitUrl}
                        />
                        {core?.timeline ? (
                            <Timeline
                                items={buildCoreItems(t, core, {
                                    busy: coreBusy,
                                    action: coreAction,
                                    progress: coreProgress,
                                    onUpdate: onUpdateCore,
                                    onRestore: onRestoreCore,
                                })}
                                hiddenLabel={coreHiddenLabel}
                            />
                        ) : null}
                        {coreError ? (
                            <Typography level="body-xs" color="danger">{coreError}</Typography>
                        ) : null}
                    </Stack>
                </Sheet>
            </Stack>
        </Dialog>
    );
}
