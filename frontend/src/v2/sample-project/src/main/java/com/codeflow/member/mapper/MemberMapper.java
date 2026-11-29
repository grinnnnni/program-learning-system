package com.codeflow.member.mapper;

import com.codeflow.member.vo.MemberVO;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface MemberMapper {

    int countByUserId(String userId);

    int insertMember(MemberVO member);
}
