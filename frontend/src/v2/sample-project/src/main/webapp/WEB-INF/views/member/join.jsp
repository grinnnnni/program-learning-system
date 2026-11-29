<%@ page contentType="text/html;charset=UTF-8" %>
<!DOCTYPE html>
<html>
<head>
    <title>회원가입</title>
</head>
<body>
<h2>회원가입</h2>
<form id="joinForm">
    <input type="text" id="userId" placeholder="아이디">
    <button type="button" onclick="checkId()">중복 확인</button>
    <input type="password" id="password" placeholder="비밀번호">
    <input type="text" id="userName" placeholder="이름">
    <input type="email" id="email" placeholder="이메일">
    <button type="button" onclick="join()">가입하기</button>
</form>

<script>
    const ctx = '${pageContext.request.contextPath}';

    // 아이디 중복 확인 요청
    function checkId() {
        const userId = document.getElementById('userId').value;
        fetch(ctx + '/member/check-id?userId=' + encodeURIComponent(userId))
            .then(res => res.json())
            .then(data => {
                alert(data.duplicate ? '이미 사용 중인 아이디입니다.' : '사용 가능한 아이디입니다.');
            });
    }

    // 회원가입 요청
    function join() {
        const member = {
            userId: document.getElementById('userId').value,
            password: document.getElementById('password').value,
            userName: document.getElementById('userName').value,
            email: document.getElementById('email').value
        };

        fetch(ctx + '/member/join', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(member)
        })
            .then(res => res.json())
            .then(data => {
                alert(data.message);
                if (data.success) {
                    location.href = ctx + '/';
                }
            });
    }
</script>
</body>
</html>
