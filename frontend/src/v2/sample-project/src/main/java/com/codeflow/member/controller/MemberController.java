package com.codeflow.member.controller;

import com.codeflow.member.exception.DuplicateMemberException;
import com.codeflow.member.service.MemberService;
import com.codeflow.member.vo.MemberVO;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.*;

import java.util.HashMap;
import java.util.Map;

@Controller
@RequestMapping("/member")
public class MemberController {

    private final MemberService memberService;

    // 생성자 주입: IoC 컨테이너가 MemberService 구현체(Bean)를 찾아 전달한다
    public MemberController(MemberService memberService) {
        this.memberService = memberService;
    }

    // 회원가입 화면 열기
    @GetMapping("/join")
    public String joinForm() {
        return "member/join";
    }

    // 아이디 중복 확인 (AJAX)
    @GetMapping("/check-id")
    @ResponseBody
    public Map<String, Object> checkId(@RequestParam String userId) {
        Map<String, Object> result = new HashMap<>();
        result.put("duplicate", memberService.isDuplicateId(userId));
        return result;
    }

    // 회원가입 처리 (AJAX)
    @PostMapping("/join")
    @ResponseBody
    public Map<String, Object> join(@RequestBody MemberVO member) {
        Map<String, Object> result = new HashMap<>();

        if (member.getUserId() == null || member.getUserId().isBlank()) {
            result.put("success", false);
            result.put("message", "아이디를 입력하세요.");
            return result;
        }

        try {
            memberService.join(member);
            result.put("success", true);
            result.put("message", "회원가입이 완료되었습니다.");
        } catch (DuplicateMemberException e) {
            result.put("success", false);
            result.put("message", e.getMessage());
        }
        return result;
    }
}
