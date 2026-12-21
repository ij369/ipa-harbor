const {
    IpatoolCoreError,
    getIpatoolCoreStatus,
    installLatestRelease,
    restoreBundledIpatool,
} = require('../../utils/ipatoolCore');
const { sendSuccess, sendError } = require('../../utils/apiResponse');

const ERROR_STATUS = {
    IPATOOL_CORE_BUSY: 409,
    IPATOOL_CORE_ALREADY_LATEST: 409,
    IPATOOL_CORE_UNSUPPORTED_PLATFORM: 400,
    IPATOOL_CORE_GITHUB_RATE_LIMITED: 503,
    IPATOOL_CORE_GITHUB_UNAVAILABLE: 502,
    IPATOOL_CORE_DOWNLOAD_FAILED: 502,
};

/** 互斥/前置条件类错误直接作为主文案，其余归入“更新失败/恢复失败” */
const STANDALONE_ERROR_CODES = new Set([
    'IPATOOL_CORE_BUSY',
    'IPATOOL_CORE_ALREADY_LATEST',
    'IPATOOL_CORE_UNSUPPORTED_PLATFORM',
]);

function sendCoreError(res, error, fallbackMessageCode, fallbackMessage) {
    const isCoreError = error instanceof IpatoolCoreError;
    const errorCode = isCoreError ? error.errorCode : 'IPATOOL_CORE_ERROR_DETAIL';
    const standalone = STANDALONE_ERROR_CODES.has(errorCode);

    return sendError(res, ERROR_STATUS[errorCode] || 500, {
        message: standalone ? error.message : fallbackMessage,
        errorMessageCode: standalone ? errorCode : fallbackMessageCode,
        error: error.message,
        errorCode: standalone ? undefined : errorCode,
    });
}

/**
 * 获取 ipatool 内核版本及最新 Release
 */
async function getIpatoolCoreHandler(req, res) {
    try {
        const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
        const timeline = req.query.timeline === '1' || req.query.timeline === 'true';
        const data = await getIpatoolCoreStatus({ refresh, timeline });
        return sendSuccess(res, {
            errorMessageCode: 'IPATOOL_CORE_STATUS_SUCCESS',
            data,
        });
    } catch (error) {
        console.error('获取 ipatool 内核状态失败:', error);
        return sendCoreError(res, error, 'IPATOOL_CORE_STATUS_FAILED', '获取内核版本失败');
    }
}

/**
 * 更新 ipatool 内核至最新 Release（仅接受服务端解析出的官方 Release，不接收客户端传入地址）
 */
async function updateIpatoolCoreHandler(req, res) {
    try {
        const data = await installLatestRelease();
        return sendSuccess(res, {
            message: '内核已更新',
            errorMessageCode: 'IPATOOL_CORE_UPDATE_SUCCESS',
            data,
        });
    } catch (error) {
        console.error('更新 ipatool 内核失败:', error.message);
        return sendCoreError(res, error, 'IPATOOL_CORE_UPDATE_FAILED', '内核更新失败');
    }
}

/**
 * 恢复镜像内置的 ipatool
 */
async function restoreIpatoolCoreHandler(req, res) {
    try {
        const data = await restoreBundledIpatool();
        return sendSuccess(res, {
            message: '已恢复内置版本',
            errorMessageCode: 'IPATOOL_CORE_RESTORE_SUCCESS',
            data,
        });
    } catch (error) {
        console.error('恢复内置 ipatool 失败:', error.message);
        return sendCoreError(res, error, 'IPATOOL_CORE_RESTORE_FAILED', '恢复内置版本失败');
    }
}

module.exports = {
    getIpatoolCoreHandler,
    updateIpatoolCoreHandler,
    restoreIpatoolCoreHandler,
};
