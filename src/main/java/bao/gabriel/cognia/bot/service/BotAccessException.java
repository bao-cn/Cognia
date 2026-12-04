package bao.gabriel.cognia.bot.service;

import bao.gabriel.cognia.common.api.ResultCode;
import bao.gabriel.cognia.common.exception.BusinessException;

/** Raised when a bot request is outside its fixed channel scope or identity policy. */
public class BotAccessException extends BusinessException {
    public BotAccessException(String message) {
        super(ResultCode.FORBIDDEN, message);
    }
}
