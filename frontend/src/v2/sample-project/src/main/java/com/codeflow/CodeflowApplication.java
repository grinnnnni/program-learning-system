package com.codeflow;

import org.mybatis.spring.annotation.MapperScan;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
@MapperScan("com.codeflow.member.mapper")
public class CodeflowApplication {

    public static void main(String[] args) {
        SpringApplication.run(CodeflowApplication.class, args);
    }
}
