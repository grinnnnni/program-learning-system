package com.codeflow.member.exception;

// 업무 규칙 위반(아이디 중복)을 표현하는 예외
public class DuplicateMemberException extends RuntimeException {

    public DuplicateMemberException(String message) {
        super(message);
    }
}
