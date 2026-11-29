package com.codeflow.member.service;

import com.codeflow.member.exception.DuplicateMemberException;
import com.codeflow.member.mapper.MemberMapper;
import com.codeflow.member.vo.MemberVO;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class MemberServiceImpl implements MemberService {

    private final MemberMapper memberMapper;
    private final PasswordEncoder passwordEncoder;

    public MemberServiceImpl(MemberMapper memberMapper, PasswordEncoder passwordEncoder) {
        this.memberMapper = memberMapper;
        this.passwordEncoder = passwordEncoder;
    }

    @Override
    @Transactional
    public void join(MemberVO member) {
        // 업무 규칙 1: 아이디는 중복될 수 없다
        if (isDuplicateId(member.getUserId())) {
            throw new DuplicateMemberException("이미 사용 중인 아이디입니다.");
        }

        // 업무 규칙 2: 비밀번호는 암호화하여 저장한다
        String encodedPassword = passwordEncoder.encode(member.getPassword());
        member.setPassword(encodedPassword);

        // 업무 규칙 3: 회원 정보를 저장한다
        memberMapper.insertMember(member);
    }

    @Override
    public boolean isDuplicateId(String userId) {
        return memberMapper.countByUserId(userId) > 0;
    }
}
