package com.codeflow.member.service;

import com.codeflow.member.vo.MemberVO;

public interface MemberService {

    void join(MemberVO member);

    boolean isDuplicateId(String userId);
}
